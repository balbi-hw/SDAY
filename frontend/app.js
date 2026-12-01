import { createElement, createButton } from './lib/dom.js';
import {
  createLiveState,
  applySnapshot,
  applyWinnerHistory,
  appendWinnerChat,
  applyReaction,
  setChatCooldown,
  remainingChatCooldown,
  ERROR_MESSAGES,
} from './live-state.js';
import { createRealtimeClient, newRequestId } from './realtime-client.js';
import { renderQuestionBoard } from './components/question-board.js';
import { renderHostPanel } from './components/host-panel.js';
import { renderPlayerPanel } from './components/player-panel.js';
import { renderBoardOverlay, updateCountdown } from './components/board-overlay.js';
import { createScoreboardDialog } from './components/scoreboard-dialog.js';
import { createFinalResultsDialog } from './components/final-results-dialog.js';
import { syncBoardHeight } from './lib/board-height.js';
import { createQuestionStartDialog } from './components/question-start-dialog.js';
import { createTeamJoinDialog } from './components/team-join-dialog.js';
import { createConnectedPlayers } from './components/connected-players.js';
import { createChatHistoryDialog } from './components/chat-history-dialog.js';
import { chatRanks, createLeaderCelebration } from './lib/chat-ranks.js';
import { createAnswerCelebration } from './lib/answer-celebration.js';
import { createHostMusicPlayer } from './components/host-music-player.js';
import { createHostBackgroundMusic } from './components/host-background-music.js';
import { createBackgroundSelector } from './components/background-selector.js';
import { createUiVisibilityToggle } from './components/ui-visibility-toggle.js';
import { updateReactionBars } from './components/message-reactions.js';

const root = document.querySelector('#app');
const isHostPage = location.pathname.replace(/\/$/, '') === '/host/admin';
const state = createLiveState(isHostPage ? 'host' : 'player');
const backgroundSelector = createBackgroundSelector();
const uiVisibility = createUiVisibilityToggle({ onChange: (hidden) => !hidden && render() });
const connectedPlayers = isHostPage ? createConnectedPlayers() : null;
const hostBackgroundMusic = isHostPage ? createHostBackgroundMusic() : null;
const hostMusic = isHostPage
  ? createHostMusicPlayer({ onPlaybackChange: hostBackgroundMusic.setSuspended })
  : null;
if (hostMusic) {
  const main = root.querySelector('main');
  main.id = 'quiz-main';
  main.append(hostMusic.playerPanel, hostBackgroundMusic.panel);
}
const leaderCelebration = createLeaderCelebration();
const answerCelebration = createAnswerCelebration();
let catalog;
let client;
let displayedCooldown = 0;
const chatHistory = createChatHistoryDialog({
  loadHistory: async (playerId) =>
    (await client.request('GET_CHAT_HISTORY', { playerId })).payload.messages,
  afterRender: () => updateReactionBars(document, state, actions.react),
});
document.body.append(chatHistory.dialog);
const scoreboard = createScoreboardDialog();
document.body.append(scoreboard.dialog);
const finalResults = createFinalResultsDialog({
  onConfirm: () => execute('CONFIRM_RESULTS'),
  onBonus: () => execute('START_BONUS_GAME'),
  beforeAnnouncement: () => {
    if (scoreboard.dialog.open) scoreboard.dialog.close();
    if (chatHistory.dialog.open) chatHistory.dialog.close();
    document.querySelector('.question-start-dialog[open]')?.close();
    document.querySelector('.team-join-dialog[open]')?.close();
  },
});
document.body.append(finalResults.confirmation, finalResults.announcement);
const questionStart = createQuestionStartDialog({
  canStart: (question) =>
    isHostPage &&
    state.connected &&
    !state.busy &&
    ['LOBBY', 'READY', 'CLOSED'].includes(state.phase) &&
    !state.used.has(question.id),
  onConfirm: async (question) => {
    const selected = await execute('SELECT_QUESTION', { questionId: question.id });
    if (selected) return execute('START_QUESTION');
  },
});
document.body.append(questionStart.dialog);
const teamJoin = isHostPage
  ? null
  : createTeamJoinDialog({
      canJoin: () => state.connected && !state.busy && !state.playerId,
      onConfirm: (nickname, teamId) => execute('JOIN', { nickname, teamId }),
    });
if (teamJoin) document.body.append(teamJoin.dialog);
const stopHeightSync = syncBoardHeight(
  root.querySelector('.board'),
  root.querySelector('.workspace'),
);

async function execute(type, payload = {}, roundId, requestId, quiet = false) {
  state.busy = true;
  state.notice = '';
  render();
  try {
    return await client.request(type, payload, roundId, requestId);
  } catch (error) {
    if (!quiet) state.notice = ERROR_MESSAGES[error.code] || error.message;
  } finally {
    state.busy = false;
    render();
  }
}

const actions = {
  openChatHistory: (message, questionId) => {
    if (isHostPage && ['LOBBY', 'READY', 'CLOSED'].includes(state.phase)) {
      if (state.connected && !state.busy)
        return execute('SHOW_CHAT_HISTORY', { playerId: message.playerId });
      return;
    }
    chatHistory.open(message, questionId);
  },
  closeSharedChat: () => execute('HIDE_CHAT_HISTORY'),
  selectQuestion: (question) =>
    questionStart.ask(
      question,
      state.practiceGame
        ? '연습 문제'
        : state.bonusGame
          ? '보너스'
          : catalog.categories.find((category) => category.id === question.categoryId).name,
    ),
  openQuestion: () => execute('START_QUESTION'),
  closeRound: () => execute('END_ROUND', {}, state.roundId),
  startMain: () => execute('START_MAIN_GAME'),
  revealImageHint: () => execute('REVEAL_IMAGE_HINT', {}, state.roundId),
  finishGame: () => execute('FINISH_GAME'),
  confirmResults: (event) => finalResults.ask(event.currentTarget),
  join: (nickname, teamId) => teamJoin?.ask(nickname, teamId),
  react: async (messageId, kind) => {
    if (
      state.role !== 'player' ||
      !state.connected ||
      !state.playerId ||
      state.phase === 'FINISHED'
    )
      return;
    try {
      await client.request('REACT', { messageId, kind });
    } catch {
      /* Server remains authoritative. */
    }
  },
  addAnswer: async (text) => {
    if (!state.connected || state.busy || remainingChatCooldown(state) > 0) return;
    if (state.chatMode === 'CHAT') {
      await execute('CHAT', { message: text }, undefined, newRequestId(), true);
    } else if (state.chatMode === 'ANSWER') {
      await execute('SUBMIT_ANSWER', { answer: text }, state.roundId, newRequestId(), true);
    }

    render();
    if (!document.querySelector('dialog[open]') && document.activeElement === document.body)
      root.querySelector('#answer')?.focus();
  },
};

function renderDetailPanel() {
  const container = root.querySelector('.detail-column');
  if (
    (!isHostPage && (!state.nickname || !state.teamId)) ||
    !container.querySelector('.chat-panel')
  )
    container.replaceChildren();
  else container.querySelector('.notice')?.remove();
  const props = { state, catalog, actions };
  const controls = root.querySelector('.host-controls');
  controls.replaceChildren();
  controls.hidden = !isHostPage;
  if (isHostPage) renderHostPanel(container, props, controls);
  else renderPlayerPanel(container, props);
  const chat = container.querySelector('.chat-panel');
  if (chat && leaderCelebration.element.parentElement !== chat)
    chat.querySelector('.messages').before(leaderCelebration.element);
  if (state.notice) {
    const notice = createElement('p', 'notice', state.notice);
    notice.setAttribute('role', 'status');
    container.append(notice);
  }
}

function render() {
  if (!catalog) return;
  displayedCooldown = remainingChatCooldown(state);
  connectedPlayers?.update(state);
  hostMusic?.update(state, catalog.musicClips);
  scoreboard.update(state);
  chatHistory.updateRanks(chatRanks(state));
  questionStart.update();
  teamJoin?.update();
  // Preserve drafts and focus when another player's server event refreshes the page.
  const draftIds = ['answer', 'nickname', 'team'];
  const previousMode = root.querySelector('.chat-panel')?.dataset.mode;
  const previousAnswer = root.querySelector('#answer');
  const wasAnswerEnabled = Boolean(previousAnswer && !previousAnswer.disabled);
  const drafts = draftIds.map((id) => [id, root.querySelector(`#${id}`)?.value]);
  const focusedId = document.activeElement?.id;
  const selection = document.activeElement?.selectionStart;
  const boardCatalog = state.practiceGame
    ? {
        categories: [{ id: 'PRACTICE', name: '연습 문제 · 노래' }],
        questions: catalog.practiceQuestions || [],
      }
    : state.bonusGame
      ? {
          categories: [{ id: 'BONUS', name: '보너스 게임' }],
          questions: catalog.bonusQuestions || [],
        }
      : catalog;
  root.querySelector('.board h1').textContent = state.practiceGame
    ? '연습 문제판'
    : state.bonusGame
      ? '보너스 문제판'
      : '오늘의 문제판';
  const footer = root.querySelector('.board-footer');
  footer.firstElementChild.textContent = state.practiceGame
    ? '연습 문제 정답자가 본 게임 첫 문제를 선택합니다.'
    : state.bonusGame
      ? '★ 보너스 정답자는 별도로 선정됩니다.'
      : '↗ 높은 번호일수록 더 높은 점수!';
  footer.lastElementChild.textContent =
    state.practiceGame || state.bonusGame ? '본 게임 점수와 별개' : '번호 × 100점';
  root.querySelector('.board-count').textContent =
    `${boardCatalog.questions.filter((q) => !state.used.has(q.id)).length}개 남음`;
  renderQuestionBoard(root.querySelector('.question-grid'), {
    state,
    catalog: boardCatalog,
    onSelect: actions.selectQuestion,
    onWinnerClick: actions.openChatHistory,
  });
  renderDetailPanel();
  if (!uiVisibility.hidden) finalResults.update(state, Boolean(catalog.bonusQuestions?.length));
  renderBoardOverlay(root.querySelector('.board'), {
    state,
    catalog: boardCatalog,
    musicControls: hostMusic?.element,
    onRevealHint: actions.revealImageHint,
    onCloseSharedChat: actions.closeSharedChat,
    onStartMain: actions.startMain,
    onToggleResult: () => {
      state.resultCollapsed = !state.resultCollapsed;
      render();
    },
  });
  const board = root.querySelector('.board');
  updateReactionBars(document, state, actions.react);
  if (answerCelebration.element.parentElement !== board) board.append(answerCelebration.element);
  if (state.resultCollapsed || state.sharedChat) answerCelebration.dismiss();
  for (const [id, value] of drafts) {
    const input = root.querySelector(`#${id}`);
    if (
      id === 'answer' &&
      previousMode !== state.chatMode &&
      !(previousMode === 'DISABLED' && state.chatMode === 'ANSWER')
    ) {
      if (input) input.value = '';
      continue;
    }
    if (input && value !== undefined && input !== previousAnswer) input.value = value;
  }
  const focused = root.querySelector(`#${focusedId || 'missing-focus'}`);
  if (focused && focused !== document.activeElement) {
    focused.focus();
    if (typeof selection === 'number' && focused.type !== 'select-one')
      focused.setSelectionRange?.(selection, selection);
  }
  const answer = root.querySelector('#answer');
  if (
    !isHostPage &&
    !uiVisibility.hidden &&
    answer &&
    !answer.disabled &&
    !document.querySelector('dialog[open]') &&
    (!wasAnswerEnabled || previousMode !== state.chatMode)
  ) {
    answer.focus({ preventScroll: true });
  }
}

async function initialize() {
  try {
    const response = await fetch(isHostPage ? '/api/host/catalog' : '/api/player/catalog');
    if (isHostPage && response.status === 401) {
      location.replace('/host');
      return;
    }
    if (!response.ok) throw new Error('문제 데이터를 가져오지 못했습니다.');
    catalog = await response.json();
    const pageActions = root.querySelector('.page-actions');
    pageActions.append(
      createElement('span', 'page-role', isHostPage ? '진행자 페이지' : '참가자 페이지'),
      backgroundSelector.element,
      uiVisibility.element,
    );
    root.querySelector('.board-scoreboard-slot').append(scoreboard.trigger);
    pageActions.append(finalResults.viewButton);
    if (isHostPage)
      pageActions.append(
        connectedPlayers.element,
        hostBackgroundMusic.button,
        createButton('로그아웃', 'logout-button', async () => {
          try {
            const response = await fetch('/api/host/logout', { method: 'POST' });
            if (!response.ok) throw new Error();
            location.replace('/host');
          } catch {
            state.notice = '로그아웃하지 못했습니다.';
            render();
          }
        }),
      );
    client = createRealtimeClient({
      host: isHostPage,
      onStatus(connected, label) {
        state.connected = connected;
        if (!connected) {
          leaderCelebration.reset();
          answerCelebration.reset();
        }
        chatHistory.connectionChanged(connected);
        root.querySelector('.header-right').textContent = label;
        render();
      },
      onIdentityLost() {
        leaderCelebration.reset();
        answerCelebration.reset();
        if (chatHistory.dialog.open) chatHistory.dialog.close();
        Object.assign(state, createLiveState(state.role));
        state.notice = '입장 정보가 만료됐습니다. 다시 입장해주세요.';
        render();
      },
      onEvent(event) {
        if (event.type === 'REACTION_UPDATED') {
          applyReaction(state, event.payload);
          updateReactionBars(document, state, actions.react);
          return;
        }
        if (event.type === 'ERROR' && event.payload.code === 'CHAT_COOLDOWN')
          setChatCooldown(state, event.payload.remainingMillis);
        if (
          ['ERROR', 'CHAT_RESULT', 'ANSWER_RESULT'].includes(event.type) &&
          event.payload.code === 'CONTENT_BLOCKED'
        )
          state.notice = ERROR_MESSAGES.CONTENT_BLOCKED;
        if (event.type === 'ROUND_WINNER_HISTORY') applyWinnerHistory(state, event.payload);
        if (event.type === 'SHARED_CHAT_HISTORY') {
          const previous = state.sharedChat;
          state.sharedChat = event.payload.playerId ? event.payload : null;
          if ((previous || state.sharedChat) && state.phase === 'CLOSED')
            state.resultCollapsed = true;
        }
        if (
          event.type === 'CHAT_MESSAGE' &&
          state.sharedChat?.playerId === event.payload.playerId &&
          !state.sharedChat.messages.some(
            (message) => message.messageId === event.payload.messageId,
          )
        ) {
          state.sharedChat.messages = [...state.sharedChat.messages, event.payload];
        }
        if (event.type === 'CHAT_MESSAGE') {
          chatHistory.append(event.payload);
          appendWinnerChat(state, event.payload);
        }
        if (event.type === 'SCOREBOARD_UPDATED' && event.stateVersion >= state.version) {
          state.scoreboard = event.payload;
        }
        if (isHostPage && event.type === 'ERROR' && event.payload.code === 'UNAUTHORIZED') {
          location.replace('/host');
          return;
        }
        if (
          [
            'STATE_SNAPSHOT',
            'QUESTION_COUNTDOWN',
            'QUESTION_STARTED',
            'QUESTION_SELECTED',
            'ROUND_ENDED',
            'GAME_FINISHED',
            'RESULTS_CONFIRMED',
            'BONUS_GAME_STARTED',
            'MAIN_GAME_STARTED',
          ].includes(event.type)
        ) {
          const currentSnapshot = event.stateVersion >= state.version;
          applySnapshot(state, event);
          if (currentSnapshot) {
            leaderCelebration.update(state);
            answerCelebration.update(state);
          }
        }
        if (
          event.type === 'CHAT_MESSAGE' &&
          !state.recentChats.some((message) => message.messageId === event.payload.messageId)
        ) {
          state.recentChats = [...state.recentChats, event.payload].slice(-100);
        }
        if (['JOINED', 'RECONNECTED'].includes(event.type)) {
          state.playerId = event.payload.playerId;
          state.nickname = event.payload.nickname;
          state.teamId = event.payload.teamId;
        }

        render();
      },
    });
    render();
  } catch (error) {
    root.replaceChildren(
      createElement('div', 'load-error', `화면을 불러올 수 없습니다. ${error.message}`),
    );
  }
}

initialize();
const countdownTicker = setInterval(() => {
  updateCountdown(root.querySelector('.board'), state);
  const remaining = remainingChatCooldown(state);
  if (remaining !== displayedCooldown) render();
}, 100);
window.addEventListener('pagehide', () => {
  hostBackgroundMusic?.stop();
  hostMusic?.stop();
  leaderCelebration.reset();
  answerCelebration.reset();
  clearInterval(countdownTicker);
  stopHeightSync();
});
