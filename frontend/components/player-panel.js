import { createElement } from '../lib/dom.js';
import { createRoomChat } from './room-chat.js';
import { TEAMS } from '../live-state.js';

export function renderPlayerPanel(aside, { state, catalog, actions }) {
  if (!state.nickname || !state.teamId) {
    const entry = createElement('form', 'card join-form');
    entry.innerHTML = `
      <span class="eyebrow">WELCOME TO THE ROOM</span>
      <h2>팀과 함께 입장하기</h2>
      <label for="nickname">함께할 이름을 알려주세요</label>
      <input
        id="nickname"
        maxlength="20"
        required
        placeholder="닉네임을 입력하세요"
      >
      <label for="team" class="team-label">소속 팀</label>
      <select id="team" name="teamId" required>
        <option value="" disabled selected>팀을 선택하세요</option>
      </select>
      <button class="primary">입장하기 →</button>
      <p class="helper">${TEAMS.length}개 팀 중 소속 팀을 선택해주세요. 닉네임과 팀은 입장 후 변경할 수 없습니다.</p>
    `;
    const teamSelect = entry.querySelector('#team');
    entry.querySelector('button').disabled = !state.connected || state.busy;
    for (const team of TEAMS) {
      const option = createElement('option', '', team.name);
      option.value = team.id;
      teamSelect.append(option);
    }
    entry.onsubmit = (event) => {
      event.preventDefault();
      const name = entry.querySelector('input').value.trim();
      if (name && teamSelect.value) {
        actions.join(name, teamSelect.value);
      }
    };
    aside.append(entry);
    return;
  }
  const profile = createElement('div', 'player-profile');
  profile.dataset.team = state.teamId;
  const team = TEAMS.find((team) => team.id === state.teamId);
  const standing = state.scoreboard.find((row) => row.teamId === state.teamId);
  const individual = state.individualScoreboard.find((row) => row.playerId === state.playerId);
  profile.append(
    createElement('strong', '', `${team.name} · ${state.nickname} 님`),
    createElement(
      'span',
      '',
      standing ? `팀 점수 ${standing.score} · ${standing.rank}위` : '점수 불러오는 중…',
    ),
    createElement(
      'span',
      '',
      individual
        ? `개인 점수 ${individual.score} · ${individual.rank}위`
        : '개인 점수 불러오는 중…',
    ),
  );
  const existingPanel = aside.querySelector('.chat-panel');
  const chat = createRoomChat({ state, actions, existingPanel });
  if (existingPanel) chat.querySelector('.player-profile').replaceWith(profile);
  else {
    chat.prepend(profile);
    aside.append(chat);
  }
}
