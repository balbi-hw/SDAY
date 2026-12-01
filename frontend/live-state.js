export const PHASE_LABELS = {
  LOBBY: '문제 선택 대기',
  READY: '공개 준비',
  COUNTDOWN: '문제 공개 준비 중',
  OPEN: '답안 접수 중',
  CLOSED: '라운드 종료',
  FINISHED: '게임 종료',
};

export const TEAMS = [
  'A301',
  'A302',
  'A303',
  'A305',
  'A306',
  'A307',
  'A308',
  'F103',
  'F104',
  '팀 없는 사람',
].map((name, index) => ({
  id: `T${index + 1}`,
  name,
}));

export function teamName(teamId) {
  return TEAMS.find((team) => team.id === teamId)?.name ?? teamId;
}

export function createLiveState(role) {
  return {
    role,
    connected: false,
    busy: false,
    version: -1,
    roundId: 0,
    phase: 'LOBBY',
    selected: null,
    used: new Set(),
    questionWinners: new Map(),
    recentChats: [],
    reactions: new Map(),
    chatCooldownUntil: 0,
    sharedChat: null,
    chatMode: 'CHAT',
    countdown: null,
    countdownDeadline: 0,
    resultCollapsed: false,
    draftMode: 'CHAT',
    nickname: '',
    playerId: '',
    teamId: '',
    scoreboard: [],
    individualScoreboard: [],
    connectedPlayers: null,
    notice: '',
    lastResult: null,
    winnerHistory: null,
    finalResults: null,
    bonusGame: false,
    practiceGame: false,
    musicQuestionId: null,
  };
}

export function applySnapshot(state, event) {
  if (event.stateVersion < state.version) return;
  const data = event.payload;
  if (data.phase !== 'CLOSED' || data.roundId !== state.roundId) state.winnerHistory = null;
  if (data.phase !== state.phase) state.resultCollapsed = false;
  if (data.countdown) {
    state.countdownDeadline =
      performance.now() + Math.max(0, data.countdown.questionOpensAt - event.serverTime);
  }
  Object.assign(state, {
    version: event.stateVersion,
    phase: data.phase,
    roundId: data.roundId,
    selected: data.question,
    used: new Set(data.usedQuestions),
    questionWinners: new Map(
      (data.questionWinners || []).map((winner) => [winner.questionId, winner]),
    ),
    scoreboard: data.scoreboard,
    individualScoreboard: data.individualScoreboard ?? [],
    connectedPlayers: data.connectedPlayers ?? null,
    lastResult: data.lastResult,
    finalResults: data.finalResults,
    bonusGame: Boolean(data.bonusGame),
    practiceGame: Boolean(data.practiceGame),
    musicQuestionId: data.musicQuestionId ?? null,
    chatMode: data.chatMode,
    countdown: data.countdown,
    recentChats: data.recentChats || [],
  });
  if (data.me) {
    state.playerId = data.me.playerId;
    state.nickname = data.me.nickname;
    state.teamId = data.me.teamId;
  }
  if (data.reactions) state.reactions = new Map(Object.entries(data.reactions));
  if (typeof data.chatCooldownMs === 'number') setChatCooldown(state, data.chatCooldownMs);
  if (data.winnerHistory) applyWinnerHistory(state, data.winnerHistory);
}

export function setChatCooldown(state, milliseconds) {
  state.chatCooldownUntil = milliseconds > 0 ? performance.now() + milliseconds : 0;
}

export function remainingChatCooldown(state) {
  return Math.max(0, Math.ceil(((state.chatCooldownUntil || 0) - performance.now()) / 1000));
}

export function applyReaction(state, summary) {
  if (!summary?.messageId) return;
  if (Object.values(summary.counts || {}).some((count) => count > 0))
    state.reactions.set(summary.messageId, summary);
  else state.reactions.delete(summary.messageId);
}

/** A separately delivered history may have an older version after a newer chat snapshot. */
export function applyWinnerHistory(state, history) {
  if (
    state.phase === 'CLOSED' &&
    history.roundId === state.roundId &&
    history.questionId === state.selected?.id &&
    history.playerId === state.lastResult?.winnerPlayerId
  ) {
    const previous = state.winnerHistory;
    if (
      !previous ||
      previous.roundId !== history.roundId ||
      previous.correctMessageId !== history.correctMessageId
    ) {
      state.winnerHistory = history;
    } else {
      const messages = new Map(history.messages.map((message) => [message.messageId, message]));
      for (const message of previous.messages) {
        if (!messages.has(message.messageId)) messages.set(message.messageId, message);
      }
      if (
        messages.size !== previous.messages.length ||
        history.messages.length > previous.messages.length
      )
        state.winnerHistory = { ...history, messages: [...messages.values()] };
    }
  }
}

export function appendWinnerChat(state, message) {
  const history = state.winnerHistory;
  if (
    state.phase !== 'CLOSED' ||
    !history ||
    history.roundId !== state.roundId ||
    message.playerId !== history.playerId ||
    history.messages.some((item) => item.messageId === message.messageId)
  )
    return;
  state.winnerHistory = { ...history, messages: [...history.messages, message] };
}

export const ERROR_MESSAGES = {
  NICKNAME_TAKEN: '이미 사용 중인 닉네임입니다.',
  INVALID_TEAM: '목록에 있는 팀 중 하나를 선택해주세요.',
  RATE_LIMITED: '답안은 0.1초 간격으로 제출할 수 있습니다.',
  ROUND_CLOSED: '이미 종료된 문제입니다.',
  ROUND_MISMATCH: '이전 문제의 답안은 제출할 수 없습니다.',
  UNAUTHORIZED: '인증이 필요합니다. 다시 입장해주세요.',
  BAD_REQUEST: '입력값을 확인해주세요. 답안은 100자까지 가능합니다.',
  SERVER_BUSY: '서버가 혼잡해 접수되지 않았습니다. 다시 시도해주세요.',
  INVALID_STATE: '현재 상태에서는 실행할 수 없습니다.',
  QUESTION_USED: '이미 사용한 문제입니다.',
  CHAT_DISABLED: '지금은 일반 채팅을 보낼 수 없습니다.',
  QUESTION_NOT_OPEN: '아직 문제가 공개되지 않았습니다.',
  CHAT_RATE_LIMITED: '일반 채팅은 0.1초 간격으로 보낼 수 있습니다.',
  CHAT_COOLDOWN: '과도한 입력으로 잠시 채팅이 제한되었습니다.',
  CONTENT_BLOCKED: '비속어 또는 부적절한 표현이 포함되어 전송되지 않았습니다. 서로 존중하는 표현을 사용해주세요.',
  REACTION_RATE_LIMITED: '반응은 0.1초 간격으로 남길 수 있습니다.',
};
