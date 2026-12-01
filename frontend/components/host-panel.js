import { createButton } from '../lib/dom.js';
import { createRoomChat } from './room-chat.js';

/** Broadcasting view: shared board/chat, with only two extra host controls. */
export function renderHostPanel(aside, { state, actions }, controls) {
  const existingPanel = aside.querySelector('.chat-panel');
  const chat = createRoomChat({ state, actions, existingPanel });
  if (!existingPanel) aside.append(chat);
  controls.append(
    createButton(
      '라운드 수동 종료',
      'secondary host-end-round',
      actions.closeRound,
      state.phase !== 'OPEN' || !state.connected || state.busy,
    ),
    createButton(
      state.practiceGame
        ? '메인 게임 문제판으로 이동'
        : state.finalResults
          ? '결과 확정 완료'
          : '결과 확정',
      'primary final-results-button',
      state.practiceGame ? actions.startMain : actions.confirmResults,
      Boolean(state.finalResults) ||
        !state.connected ||
        state.busy ||
        (state.practiceGame && state.phase !== 'CLOSED'),
    ),
  );
}
