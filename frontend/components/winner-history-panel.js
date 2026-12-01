import { createElement } from '../lib/dom.js';
import { chatRanks, applyChatRank } from '../lib/chat-ranks.js';
import { createReactionBar } from './message-reactions.js';

/** Live winner timeline, with the exact correct message kept highlighted. */
export function createWinnerHistoryPanel(winner) {
  const panel = createElement('section', 'card winner-history-panel');
  panel.dataset.team = winner.winnerTeamId;
  const heading = createElement('div', 'winner-history-heading');
  heading.append(
    createElement('span', 'eyebrow', 'WINNER CHAT'),
    createElement('h2', '', `${winner.nickname}님의 채팅 내역`),
    createElement('p', 'winner-history-status', '공개 채팅·답안 · 실시간 업데이트'),
  );
  const list = createElement('div', 'winner-history-messages');
  list.setAttribute('aria-label', '정답자의 채팅과 답안 내역');
  list.tabIndex = 0;
  panel.append(heading, list);
  return panel;
}

const renderedHistories = new WeakMap();

export function updateWinnerHistoryPanel(panel, state, winner) {
  applyChatRank(
    panel,
    panel.querySelector('.winner-history-heading'),
    chatRanks(state).get(winner.winnerPlayerId)?.rank,
  );
  const history = state.winnerHistory;
  const list = panel.querySelector('.winner-history-messages');
  const status = panel.querySelector('.winner-history-status');
  if (
    !history ||
    history.roundId !== winner.roundId ||
    history.playerId !== winner.winnerPlayerId
  ) {
    if (!renderedHistories.has(panel)) {
      list.replaceChildren(
        createElement(
          'p',
          'chat-history-empty',
          state.connected ? '정답자의 채팅 내역을 불러오는 중…' : '연결을 기다리는 중…',
        ),
      );
    }
    return;
  }
  const previous = renderedHistories.get(panel);
  if (previous === history) return;
  const atBottom = !previous || list.scrollHeight - list.scrollTop - list.clientHeight < 32;
  const previousScroll = list.scrollTop;
  const appendOnly =
    previous?.correctMessageId === history.correctMessageId &&
    previous.messages.length <= history.messages.length &&
    previous.messages.every(
      (message, index) => message.messageId === history.messages[index].messageId,
    );
  status.textContent = `공개 채팅·답안 · ${history.messages.length}개 · 실시간 업데이트`;
  const fragment = document.createDocumentFragment();
  for (const message of history.messages.slice(appendOnly ? previous.messages.length : 0)) {
    const correct = message.messageId === history.correctMessageId;
    const row = createElement('div', `chat-history-row${correct ? ' winner-correct-message' : ''}`);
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
    if (correct) row.append(createElement('span', 'winner-answer-label', '✓ 정답'));
    row.append(createElement('p', '', message.message));
    if (message.messageId) row.append(createReactionBar(message.messageId));
    fragment.append(row);
  }
  if (appendOnly) list.append(fragment);
  else list.replaceChildren(fragment);
  renderedHistories.set(panel, history);
  list.scrollTop = atBottom ? list.scrollHeight : previousScroll;
}
