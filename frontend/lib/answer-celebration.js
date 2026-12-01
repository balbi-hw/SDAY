import { createElement } from './dom.js';

/** Only a server-confirmed winner of the currently displayed round can be celebrated. */
export function roundWinner(state) {
  const result = state.lastResult;
  if (
    state.phase !== 'CLOSED' ||
    !result?.winnerPlayerId ||
    !result.winnerTeamId ||
    result.roundId !== state.roundId ||
    result.questionId !== state.selected?.id
  )
    return null;
  const player = state.questionWinners?.get(result.questionId);
  return {
    ...result,
    nickname:
      player?.nickname ??
      state.individualScoreboard?.find((row) => row.playerId === result.winnerPlayerId)?.nickname ??
      '정답자',
  };
}

/** A board-scoped, non-blocking burst, played only after observing that round open. */
export function createAnswerCelebration({ duration = 1900 } = {}) {
  const element = createElement('div', 'answer-celebration');
  element.setAttribute('aria-hidden', 'true');
  element.hidden = true;
  let openRound = null;
  let timer;

  function dismiss() {
    clearTimeout(timer);
    element.hidden = true;
    element.replaceChildren();
    delete element.dataset.team;
  }

  function reset() {
    openRound = null;
    dismiss();
  }

  function update(state) {
    if (!state.connected) return reset();
    if (state.phase === 'OPEN') {
      openRound = state.roundId;
      dismiss();
      return;
    }
    const winner = roundWinner(state);
    const fresh = winner && openRound === winner.roundId;
    openRound = null;
    if (!winner) return dismiss();
    if (!fresh) return;
    dismiss();
    element.dataset.team = winner.winnerTeamId;
    for (let i = 0; i < 24; i++) {
      const piece = createElement('i', 'answer-confetti');
      const left = i % 2 === 0;
      const offset = 4 + ((i * 7) % 25);
      piece.style.setProperty('--x', `${left ? offset : 100 - offset}%`);
      piece.style.setProperty('--drift', `${(left ? 1 : -1) * (20 + ((i * 13) % 55))}px`);
      piece.style.setProperty('--spin', `${(i % 2 === 0 ? 1 : -1) * (180 + i * 29)}deg`);
      piece.style.setProperty('--duration', `${1100 + ((i * 73) % 650)}ms`);
      piece.style.setProperty('--delay', `${(i % 5) * 35}ms`);
      piece.dataset.color = String(i % 4);
      element.append(piece);
    }
    element.hidden = false;
    timer = setTimeout(dismiss, duration);
  }

  return { element, update, dismiss, reset };
}
