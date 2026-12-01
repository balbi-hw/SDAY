import { createElement } from '../lib/dom.js';
import { applyChatRank } from '../lib/chat-ranks.js';
import { createReactionBar } from './message-reactions.js';

/** Load one player's public timeline on demand; keep it mounted during room updates. */
export function createChatHistoryDialog({ loadHistory, afterRender = () => {} }) {
  const dialog = createElement('dialog', 'scoreboard-dialog chat-history-dialog');
  dialog.setAttribute('aria-labelledby', 'chat-history-title');
  dialog.innerHTML = `
    <div class="scoreboard-heading">
      <div><span class="eyebrow">CHAT HISTORY</span><h2 id="chat-history-title"></h2></div>
      <button type="button" class="scoreboard-close" aria-label="채팅 내역 닫기">×</button>
    </div>
    <p class="scoreboard-status" role="status"></p>
    <div class="chat-history-messages" aria-label="유저별 채팅 내역"></div>
  `;
  const title = dialog.querySelector('h2');
  const status = dialog.querySelector('[role="status"]');
  const list = dialog.querySelector('.chat-history-messages');
  const close = dialog.querySelector('button');
  let selected = null;
  let generation = 0;
  let messages = new Map();
  let loading = false;
  let ranks = new Map();

  function updateRanks(nextRanks) {
    ranks = nextRanks;
    applyChatRank(dialog, title.parentElement, ranks.get(selected?.playerId)?.rank);
  }

  function renderMessages() {
    const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 32;
    list.replaceChildren();
    for (const item of messages.values()) {
      const row = createElement('div', 'chat-history-row');
      if (Number.isFinite(item.serverTime)) {
        const time = createElement(
          'time',
          '',
          new Date(item.serverTime).toLocaleTimeString('ko-KR'),
        );
        time.dateTime = new Date(item.serverTime).toISOString();
        row.append(time);
      }
      row.append(createElement('p', '', item.message));
      if (item.messageId) row.append(createReactionBar(item.messageId));
      list.append(row);
    }
    if (!messages.size && !loading)
      list.append(createElement('p', 'chat-history-empty', '아직 채팅 내역이 없습니다.'));
    if (atBottom) list.scrollTop = list.scrollHeight;
    afterRender();
  }

  async function refresh() {
    if (!selected || !dialog.open) return;
    const current = ++generation;
    const playerId = selected.playerId;
    loading = true;
    status.textContent = '채팅 내역을 불러오는 중…';
    try {
      const history = await loadHistory(playerId);
      if (current !== generation || !dialog.open) return;
      // Messages arriving while the request was in flight may already be in the dialog.
      messages = new Map([...history, ...messages.values()].map((item) => [item.messageId, item]));
      status.textContent = `총 ${messages.size}개 메시지 · 실시간 업데이트`;
    } catch (error) {
      if (current !== generation || !dialog.open) return;
      status.textContent = `채팅 내역을 불러오지 못했습니다. ${error.message}`;
    } finally {
      if (current === generation && dialog.open) {
        loading = false;
        renderMessages();
      }
    }
  }

  function open(message, questionId) {
    selected = { playerId: message.playerId, nickname: message.nickname, questionId };
    if (message.teamId) dialog.dataset.team = message.teamId;
    else delete dialog.dataset.team;
    messages = new Map();
    title.textContent = `${selected.nickname}님의 채팅 내역`;
    updateRanks(ranks);
    list.replaceChildren();
    if (!dialog.open) dialog.showModal();
    document.body.classList.add('modal-open');
    close.focus();
    refresh();
  }

  function append(message) {
    if (!dialog.open || message.playerId !== selected?.playerId || messages.has(message.messageId))
      return;
    messages.set(message.messageId, message);
    if (!loading) status.textContent = `총 ${messages.size}개 메시지 · 실시간 업데이트`;
    renderMessages();
  }

  function connectionChanged(connected) {
    if (!dialog.open) return;
    if (connected) refresh();
    else {
      generation++;
      loading = false;
      status.textContent = '연결 끊김 · 마지막으로 받은 채팅 내역입니다.';
    }
  }

  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => {
    generation++;
    document.body.classList.remove('modal-open');
    const playerId = selected?.playerId;
    const questionId = selected?.questionId;
    selected = null;
    updateRanks(ranks);
    messages.clear();
    list.replaceChildren();
    const source = questionId
      ? Array.from(document.querySelectorAll('.question-tile')).find(
          (button) => button.dataset.questionId === questionId,
        )
      : Array.from(document.querySelectorAll('.chat-author')).find(
          (button) => button.dataset.playerId === playerId,
        );
    source?.focus();
  });
  return { dialog, open, append, connectionChanged, updateRanks };
}
