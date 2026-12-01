import { createElement } from './dom.js';

const RANK_ICONS = { 1: '👑', 2: '🥈', 3: '🥉' };

/** The server's frozen podium takes precedence once the main game is confirmed. */
export function chatRanks(state) {
  const standings = state.finalResults
    ? (state.finalResults.individualPodium ?? [])
    : (state.individualScoreboard ?? []);
  return new Map(
    standings
      .filter((player) => player.score > 0 && Object.hasOwn(RANK_ICONS, player.rank))
      .map((player) => [player.playerId, player]),
  );
}

export function applyChatRank(element, badgeContainer, rank) {
  let badge = badgeContainer.querySelector(':scope > .chat-rank-badge');
  if (!Object.hasOwn(RANK_ICONS, rank)) {
    delete element.dataset.rank;
    badge?.remove();
    return;
  }
  element.dataset.rank = String(rank);
  if (!badge) {
    badge = createElement('span', 'chat-rank-badge');
    badgeContainer.append(badge);
  }
  const label = `${RANK_ICONS[rank]} ${rank}위`;
  if (badge.textContent !== label) badge.textContent = label;
  badge.setAttribute('aria-label', `개인 ${rank}위`);
}

/** Announce only newly arriving positive-score leaders, not repeated snapshots or reconnects. */
export function createLeaderCelebration({ duration = 4000 } = {}) {
  const element = createElement('div', 'chat-leader-celebration');
  element.setAttribute('role', 'status');
  element.hidden = true;
  let previous = null;
  let timer;

  function hide() {
    clearTimeout(timer);
    element.hidden = true;
    element.replaceChildren();
  }

  function reset() {
    previous = null;
    hide();
  }

  function update(state) {
    if (!state.connected || state.finalResults || state.bonusGame || state.phase === 'FINISHED') {
      reset();
      return;
    }
    const leaders = [...chatRanks(state).values()].filter((player) => player.rank === 1);
    const newcomers = previous ? leaders.filter((player) => !previous.has(player.playerId)) : [];
    previous = new Set(leaders.map((player) => player.playerId));
    if (!newcomers.length) return;
    const names = newcomers
      .slice(0, 2)
      .map((player) => player.nickname)
      .join(', ');
    const summary = newcomers.length > 2 ? `${names} 외 ${newcomers.length - 2}명` : names;
    hide();
    element.append(
      createElement('strong', '', '👑 새로운 선두!'),
      createElement(
        'span',
        '',
        `${summary}님이 개인 ${leaders.length > 1 ? '공동 ' : ''}1위에 올랐습니다!`,
      ),
    );
    element.hidden = false;
    timer = setTimeout(hide, duration);
  }

  return { element, update, reset };
}
