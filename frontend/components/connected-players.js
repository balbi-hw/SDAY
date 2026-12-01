import { createElement } from '../lib/dom.js';

export function createConnectedPlayers() {
  const badge = createElement('span', 'connected-players');
  badge.setAttribute('role', 'status');
  badge.setAttribute('aria-live', 'polite');
  return {
    element: badge,
    update(state) {
      const count =
        state.connected && Number.isInteger(state.connectedPlayers)
          ? `${state.connectedPlayers}명`
          : '확인 중';
      badge.textContent = `현재 접속자 ${count}`;
    },
  };
}
