import { createElement } from '../lib/dom.js';
import { applyChatRank } from '../lib/chat-ranks.js';
import { createReactionBar } from './message-reactions.js';

/** Render plain text with the author's current individual rank, separate from team color. */
export function createChatPanel({
  enabled,
  inputEnabled = enabled,
  onSubmit,
  existingPanel,
  mode,
  recentChats = [],
  currentPlayerId,
  ranks = new Map(),
  onPlayerClick,
  cooldownSeconds = 0,
}) {
  enabled = enabled && cooldownSeconds === 0;
  const answerMode = mode === 'ANSWER';
  const disabledMode = mode === 'DISABLED';
  const preparingAnswer = disabledMode && inputEnabled;
  const panel = existingPanel || createElement('section', 'chat-panel card');
  panel.dataset.mode = mode;
  if (!existingPanel)
    panel.innerHTML = `
    <div class="panel-heading">
      <div><span class="eyebrow">ROOM CHAT</span>
        <h2></h2>
      </div>
      <span class="tag"></span>
    </div>
    <div class="messages" role="log" aria-label="전체 메시지" aria-live="polite"></div>
    <form class="answer-form">
      <label for="answer"></label>
      <div class="input-row">
        <input id="answer" autocomplete="off">
        <button class="send">↑</button>
      </div>
      <p></p>
    </form>
  `;
  panel.querySelector('h2').textContent = answerMode
    ? '답안 제출'
    : disabledMode
      ? '문제 공개 준비 중'
      : '일반 채팅';
  panel.querySelector('.tag').textContent =
    cooldownSeconds > 0
      ? `입력 제한 · ${cooldownSeconds}초`
      : answerMode
        ? '답안 접수 중 · 횟수 제한 없음'
        : disabledMode
          ? '제출 대기'
          : '전체 공개';
  panel.querySelector('.answer-form label').textContent =
    answerMode || preparingAnswer ? '정답 입력' : '메시지 입력';
  panel.querySelector('.answer-form p').textContent =
    cooldownSeconds > 0
      ? `과도한 입력으로 제한되었습니다. ${cooldownSeconds}초 후 전송할 수 있습니다.`
      : answerMode
        ? '답안도 모두에게 보입니다. 0.1초 간격 · 도배 시 20초 제한'
        : disabledMode
          ? '미리 입력할 수 있습니다. 문제 공개 후 제출할 수 있습니다.'
          : '메시지는 모두에게 보입니다. 최대 200자 · 0.1초 간격 · 도배 시 20초 제한';
  panel.querySelector('.answer-form p').classList.toggle('chat-cooldown', cooldownSeconds > 0);
  const input = panel.querySelector('input');
  const maxLength = answerMode || preparingAnswer ? 100 : 200;
  if (input.maxLength !== maxLength) input.maxLength = maxLength;
  input.placeholder = answerMode
    ? '정답을 입력해주세요'
    : disabledMode
      ? preparingAnswer
        ? '미리 입력하세요 · 공개 후 제출 가능'
        : '문제 공개를 기다려주세요'
      : mode === 'READ_ONLY'
        ? '채팅 기록 확인'
        : '함께 이야기해보세요';
  if (input.disabled === inputEnabled) input.disabled = !inputEnabled;
  const send = panel.querySelector('.send');
  send.disabled = !enabled;
  send.setAttribute('aria-label', answerMode ? '정답 제출' : '메시지 보내기');
  const log = panel.querySelector('.messages');
  log.replaceChildren();
  for (const message of recentChats) {
    const ownMessage = Boolean(currentPlayerId) && message.playerId === currentPlayerId;
    const row = createElement(
      'div',
      `message public-message ${ownMessage ? 'message-outgoing' : 'message-incoming'}`,
    );
    const author = createElement('small');
    if (message.teamId) row.dataset.team = message.teamId;
    if (onPlayerClick && message.playerId) {
      const button = createElement('button', 'chat-author', message.nickname);
      button.type = 'button';
      button.dataset.playerId = message.playerId;
      button.setAttribute('aria-haspopup', 'dialog');
      button.setAttribute('aria-label', `${message.nickname}님의 채팅 내역 보기`);
      button.addEventListener('click', () => onPlayerClick(message));
      author.append(button);
    } else author.textContent = message.nickname;
    applyChatRank(row, author, ranks.get(message.playerId)?.rank);
    row.append(author, createElement('p', '', message.message));
    if (message.messageId) row.append(createReactionBar(message.messageId));
    log.append(row);
  }
  if (!recentChats.length) {
    const empty = createElement('div', 'chat-empty');
    empty.append(
      createElement('strong', '', '팀과 함께 이야기를 나눠보세요'),
      createElement('p', '', '문제가 공개되면 이곳에서 정답을 제출합니다.'),
    );
    log.append(empty);
  }
  if (!existingPanel) {
    input.addEventListener('compositionstart', () => {
      input.dataset.composing = 'true';
    });
    input.addEventListener('compositionend', () => {
      delete input.dataset.composing;
    });
    input.addEventListener('keydown', (event) => {
      if (
        event.key === 'Enter' &&
        (event.isComposing || event.keyCode === 229 || input.dataset.composing)
      )
        event.preventDefault();
    });
  }
  panel.querySelector('form').onsubmit = (event) => {
    event.preventDefault();
    if (!enabled || input.dataset.composing || !input.value.trim()) return;
    const text = input.value.trim();
    input.value = '';
    onSubmit(text);
  };
  // Scrolling takes place after mounting, so the actual scroll height is available.
  requestAnimationFrame(() => {
    log.scrollTop = log.scrollHeight;
  });
  return panel;
}
