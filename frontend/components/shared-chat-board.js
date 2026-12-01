import { createButton, createElement } from '../lib/dom.js';
import { teamName } from '../live-state.js';
import { chatRanks, applyChatRank } from '../lib/chat-ranks.js';
import { createReactionBar } from './message-reactions.js';

/** Shared, board-scoped display; only the host can dismiss it for the room. */
export function renderSharedChatBoard(board, { state, onClose }) {
  const history = state.sharedChat;
  let overlay = board.querySelector('.shared-chat-overlay');
  const samePlayer = overlay?.dataset.playerId === history.playerId;
  if (!samePlayer) {
    board.querySelector('.board-overlay')?.remove();
    overlay = createElement('section', 'board-overlay shared-chat-overlay');
    overlay.dataset.playerId = history.playerId;
    overlay.dataset.team = history.teamId;
    overlay.setAttribute('aria-label', '진행자가 공유한 채팅 내역');
    const card = createElement('section', 'shared-chat-card card');
    const heading = createElement('div', 'shared-chat-heading');
    const title = createElement('div');
    title.append(
      createElement('span', 'eyebrow', 'SHARED CHAT'),
      createElement('h2', '', `${history.nickname}님의 이야기`),
      createElement('p', 'shared-chat-team', `${teamName(history.teamId)} · 전체 화면 공유 중`),
    );
    heading.append(title);
    if (state.role === 'host')
      heading.append(createButton('문제판으로 돌아가기', 'secondary shared-chat-close', onClose));
    const messages = createElement('div', 'shared-chat-messages');
    messages.setAttribute('role', 'log');
    messages.setAttribute('aria-label', '공유된 메시지');
    card.append(heading, messages);
    overlay.append(card);
    board.append(overlay);
  }
  applyChatRank(
    overlay,
    overlay.querySelector('.shared-chat-heading > div'),
    chatRanks(state).get(history.playerId)?.rank,
  );
  const close = overlay.querySelector('.shared-chat-close');
  if (close) close.disabled = !state.connected || state.busy;
  const list = overlay.querySelector('.shared-chat-messages');
  const atBottom = !samePlayer || list.scrollHeight - list.scrollTop - list.clientHeight < 32;
  const existing = new Set(
    Array.from(list.querySelectorAll('[data-message-id]'), (row) => row.dataset.messageId),
  );
  if (history.messages.length) list.querySelector('.chat-history-empty')?.remove();
  // A reconnect can replace the server's timeline; do not leave stale rows on screen.
  if (
    existing.size > history.messages.length ||
    history.messages.some(
      (message, index) => index < existing.size && !existing.has(message.messageId),
    )
  ) {
    list.replaceChildren();
    existing.clear();
  }
  if (!history.messages.length && !list.firstChild)
    list.append(createElement('p', 'chat-history-empty', '아직 채팅 내역이 없습니다.'));
  for (const message of history.messages) {
    if (existing.has(message.messageId)) continue;
    const row = createElement('div', 'chat-history-row');
    row.dataset.messageId = message.messageId;
    if (Number.isFinite(message.serverTime)) {
      const time = createElement(
        'time',
        '',
        new Date(message.serverTime).toLocaleTimeString('ko-KR'),
      );
      time.dateTime = new Date(message.serverTime).toISOString();
      row.append(time);
    }
    row.append(createElement('p', '', message.message));
    if (message.messageId) row.append(createReactionBar(message.messageId));
    list.append(row);
  }
  if (atBottom) list.scrollTop = list.scrollHeight;
}
