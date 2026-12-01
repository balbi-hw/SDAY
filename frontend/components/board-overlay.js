import { createElement, createButton } from '../lib/dom.js';
import { createQuestionCard } from './question-card.js';
import { renderSharedChatBoard } from './shared-chat-board.js';
import { roundWinner } from '../lib/answer-celebration.js';
import { createWinnerHistoryPanel, updateWinnerHistoryPanel } from './winner-history-panel.js';

/** Board-scoped overlay: the chat panel remains independently usable. */
export function renderBoardOverlay(
  board,
  { state, catalog, onToggleResult, onCloseSharedChat, musicControls, onRevealHint, onStartMain },
) {
  board.querySelector('.recent-result-button')?.remove();
  board.querySelector('.next-question-note')?.remove();
  const showingResult = Boolean(
    state.phase === 'CLOSED' && state.selected && !state.resultCollapsed && !state.sharedChat,
  );
  board.querySelector('.question-grid')?.toggleAttribute('inert', showingResult);

  // The practice winner keeps the first-pick announcement after entering the main lobby.
  if (!state.practiceGame && !state.bonusGame && state.phase === 'LOBBY') {
    const firstPicker = state.questionWinners?.get(state.lastResult?.questionId);
    if (
      firstPicker &&
      catalog.practiceQuestions?.some((q) => q.id === state.lastResult?.questionId)
    ) {
      const note = createElement(
        'p',
        'next-question-note',
        state.playerId === firstPicker.playerId
          ? '축하합니다! 메인 게임의 첫 문제를 골라주세요.'
          : `${firstPicker.nickname}님이 메인 게임의 첫 문제를 선택합니다.`,
      );
      note.dataset.team = firstPicker.teamId;
      board.querySelector('.question-grid')?.before(note);
    }
  }

  function resultButton() {
    return state.practiceGame && state.role === 'host'
      ? createButton(
          '메인 게임 문제판으로 이동',
          'secondary practice-main-button',
          onStartMain,
          !state.connected || state.busy,
        )
      : createButton('문제판 보기', 'secondary', onToggleResult);
  }

  if (state.sharedChat && ['LOBBY', 'READY', 'CLOSED'].includes(state.phase)) {
    renderSharedChatBoard(board, { state, onClose: onCloseSharedChat });
    return;
  }
  const winner = roundWinner(state);
  if (winner && !state.resultCollapsed) {
    // Keep the history column mounted across room updates so scrolling is never interrupted.
    let overlay = board.querySelector('.winner-result-overlay');
    const sameRound = overlay?.dataset.roundId === String(winner.roundId);
    const viewer = JSON.stringify([state.playerId, state.teamId]);
    const createResultCard = () => {
      const card = createQuestionCard({ state, catalog });
      if (state.role === 'host' && musicControls && !musicControls.hidden)
        card.append(musicControls);
      card.append(resultButton());
      return card;
    };
    if (!sameRound) {
      board.querySelector('.board-overlay')?.remove();
      overlay = createElement('section', 'board-overlay question-overlay winner-result-overlay');
      overlay.dataset.roundId = String(winner.roundId);
      overlay.dataset.viewer = viewer;
      overlay.setAttribute('aria-label', '정답 발표와 정답자 채팅 내역');
      overlay.append(createResultCard(), createWinnerHistoryPanel(winner));
      board.append(overlay);
    } else if (overlay.dataset.viewer !== viewer) {
      const previousCard = overlay.querySelector('.question-preview');
      const card = createResultCard();
      const scrollTop = previousCard.scrollTop;
      previousCard.replaceWith(card);
      card.scrollTop = scrollTop;
      overlay.dataset.viewer = viewer;
    }
    updateWinnerHistoryPanel(overlay.querySelector('.winner-history-panel'), state, winner);
    const mainButton = overlay.querySelector('.practice-main-button');
    if (mainButton) mainButton.disabled = !state.connected || state.busy;
    return;
  }
  board.querySelector('.board-overlay')?.remove();

  if (state.phase === 'COUNTDOWN') {
    const overlay = createElement('div', 'board-overlay countdown-overlay');
    overlay.setAttribute('role', 'status');
    overlay.append(
      createElement('span', 'countdown-eyebrow', 'GET READY'),
      createElement('strong', 'countdown-number', ''),
      createElement('p', '', '곧 문제가 공개됩니다'),
      createElement('small', '', '미리 입력할 수 있으며 문제 공개 후 제출할 수 있습니다.'),
    );
    board.append(overlay);
    updateCountdown(board, state);
    return;
  }
  if (!state.selected || !['OPEN', 'CLOSED'].includes(state.phase)) return;
  if (state.phase === 'CLOSED' && state.resultCollapsed) {
    board.append(
      createButton('최근 문제 결과 보기', 'recent-result-button secondary', onToggleResult),
    );
    return;
  }
  const overlay = createElement('section', 'board-overlay question-overlay');
  if (state.phase === 'OPEN' && (state.selected.imageUrl || state.selected.imageUrls?.length)) {
    overlay.classList.add('photo-question-overlay');
  }
  overlay.setAttribute('aria-label', state.phase === 'OPEN' ? '현재 공개 문제' : '최근 문제 결과');
  const card = createQuestionCard({ state, catalog });
  if (
    state.phase === 'OPEN' &&
    state.role === 'host' &&
    state.selected.hasAdditionalImage &&
    !state.selected.additionalImageUrl &&
    onRevealHint
  )
    card.append(
      createButton(
        '추가 힌트 공개',
        'primary reveal-image-hint',
        onRevealHint,
        state.busy || !state.connected,
      ),
    );
  if (state.phase === 'OPEN' && state.role === 'host' && musicControls && !musicControls.hidden)
    card.append(musicControls);
  if (state.phase === 'CLOSED') card.append(resultButton());
  overlay.append(card);
  board.append(overlay);
}

export function updateCountdown(board, state) {
  const number = board?.querySelector('.countdown-number');
  if (!number || state.phase !== 'COUNTDOWN') return;
  const seconds = Math.max(0, Math.ceil((state.countdownDeadline - performance.now()) / 1000));
  const label = seconds > 0 ? String(Math.min(3, seconds)) : '공개 준비 중';
  number.classList.toggle('is-waiting', seconds === 0);
  if (number.textContent !== label) number.textContent = label;
}
