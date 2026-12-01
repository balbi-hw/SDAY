import { createElement } from '../lib/dom.js';

const REACTIONS = [
  ['UP', '👍', '좋아요'],
  ['DOWN', '👎', '싫어요'],
  ['HEART', '❤️', '하트'],
  ['SKULL', null, '무한도전 해골'],
];

export function createReactionBar(messageId) {
  const bar = createElement('div', 'reaction-bar');
  bar.dataset.reactionMessageId = messageId;
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', '메시지 반응');
  bar.hidden = true;
  for (const [kind, emoji, label] of REACTIONS) {
    const button = createElement('button', 'reaction-button');
    button.type = 'button';
    button.dataset.kind = kind;
    button.dataset.count = '0';
    button.title = label;
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-pressed', 'false');
    if (emoji) button.append(createElement('span', 'reaction-emoji', emoji));
    else {
      const icon = createElement('img', 'reaction-skull');
      icon.src = '/reaction-skull.jpg';
      icon.alt = '';
      icon.draggable = false;
      button.append(icon);
    }
    button.append(createElement('span', 'reaction-count', '0'));
    bar.append(button);
  }
  return bar;
}

export function updateReactionBars(root, state, onReact) {
  const enabled =
    state.role === 'player' &&
    Boolean(state.playerId) &&
    state.connected &&
    state.phase !== 'FINISHED';
  for (const bar of root.querySelectorAll('.reaction-bar')) {
    const messageId = bar.dataset.reactionMessageId;
    const summary = state.reactions?.get(messageId);
    const hasReactions = Object.values(summary?.counts || {}).some((count) => count > 0);
    bar.hidden = !enabled && !hasReactions;
    bar.dataset.enabled = String(enabled);
    bar.classList.toggle('has-reactions', hasReactions);
    for (const button of bar.querySelectorAll('.reaction-button')) {
      const kind = button.dataset.kind;
      const count = summary?.counts?.[kind] || 0;
      button.dataset.count = String(count);
      button.querySelector('.reaction-count').textContent = String(count);
      button.setAttribute('aria-pressed', String(summary?.mine === kind));
      button.setAttribute('aria-label', `${button.title} ${count}개`);
      button.disabled = !enabled;
      button.onclick = enabled ? () => onReact(messageId, kind) : null;
    }
  }
}
