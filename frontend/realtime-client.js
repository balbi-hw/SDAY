/** Native WebSocket transport. Game decisions always come from the server. */
export function createRealtimeClient({ host, onEvent, onStatus, onIdentityLost }) {
  let socket;
  let retry = 0;
  let stopped = false;
  const pending = new Map();

  function identity() {
    try {
      const saved = JSON.parse(sessionStorage.getItem('quiz-player') || 'null');
      if (!saved) return null;
      if (typeof saved.playerId !== 'string' || typeof saved.token !== 'string') {
        sessionStorage.removeItem('quiz-player');
        return null;
      }
      return saved;
    } catch {
      sessionStorage.removeItem('quiz-player');
      return null;
    }
  }

  function request(type, payload = {}, roundId, requestId = newRequestId()) {
    if (!socket || socket.readyState !== WebSocket.OPEN)
      return Promise.reject(new Error('연결이 끊겼습니다. 재접속을 기다려주세요.'));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(requestId);
        reject(new Error('응답을 확인하지 못했습니다. 서버 상태를 확인해주세요.'));
        socket.close();
      }, 15_000);
      pending.set(requestId, { resolve, reject, timer });
      socket.send(JSON.stringify({ type, requestId, payload, ...(roundId ? { roundId } : {}) }));
    });
  }

  function connect() {
    onStatus(false, retry ? '재접속 중…' : '서버 연결 중…');
    socket = new WebSocket(
      `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws`,
    );
    socket.addEventListener('open', async () => {
      retry = 0;
      try {
        if (host) await request('HOST_AUTH');
        else if (identity()) await request('RECONNECT', identity());
        await request('GET_STATE');
        onStatus(true, '서버 연결됨');
      } catch (error) {
        if (host) {
          stopped = true;
          location.replace('/host');
        } else if (error.code === 'INVALID_TOKEN') {
          sessionStorage.removeItem('quiz-player');
          onIdentityLost();
          try {
            await request('GET_STATE');
            onStatus(true, '다시 입장해주세요');
          } catch {
            socket.close();
          }
        } else {
          socket.close();
        }
      }
    });
    socket.addEventListener('message', ({ data }) => {
      const event = JSON.parse(data);
      if (event.type === 'JOINED') {
        sessionStorage.setItem(
          'quiz-player',
          JSON.stringify({ playerId: event.payload.playerId, token: event.payload.token }),
        );
      }
      if (
        event.type === 'ERROR' &&
        ['AUTH_REPLACED', 'SESSION_REPLACED'].includes(event.payload.code)
      ) {
        stopped = true;
        onStatus(false, '다른 창에서 연결되어 이 창의 연결이 종료됐습니다.');
        socket.close();
      }
      const item = pending.get(event.requestId);
      if (item && event.type !== 'ANSWER_RECEIVED') {
        clearTimeout(item.timer);
        pending.delete(event.requestId);
        if (event.type === 'ERROR') {
          const error = new Error(event.payload.code);
          error.code = event.payload.code;
          item.reject(error);
        } else item.resolve(event);
      }
      onEvent(event);
    });
    socket.addEventListener('close', (event) => {
      if (event.code === 4001) {
        stopped = true;
        onStatus(false, '다른 창에서 입장하여 이 창의 연결이 종료됐습니다.');
      }
      for (const { reject, timer } of pending.values()) {
        clearTimeout(timer);
        reject(new Error('연결이 끊겨 처리 결과를 확인하지 못했습니다.'));
      }
      pending.clear();
      if (stopped) return;
      onStatus(false, '연결 끊김 · 재접속 중…');
      setTimeout(connect, Math.min(1000 * 2 ** retry++, 5000));
    });
  }

  connect();
  return { request };
}

// randomUUID requires a secure context; LAN HTTP still supports getRandomValues.
export function newRequestId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (value) =>
    value.toString(16).padStart(2, '0'),
  ).join('');
}
