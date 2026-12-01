import { createElement, createButton } from '../lib/dom.js';
import { teamName } from '../live-state.js';

/** Keep the dialog mounted so live updates never close it or move keyboard focus. */
export function createScoreboardDialog() {
  const trigger = createButton('팀·개인 점수판', 'scoreboard-button', open);
  let mode = 'team';
  let latestState;
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-controls', 'team-scoreboard');
  const dialog = createElement('dialog', 'scoreboard-dialog');
  dialog.id = 'team-scoreboard';
  dialog.setAttribute('aria-labelledby', 'scoreboard-title');
  dialog.setAttribute('aria-modal', 'true');
  dialog.innerHTML = `
    <div class="scoreboard-heading">
      <div><span class="eyebrow">SCOREBOARD</span><h2 id="scoreboard-title">팀 점수판</h2></div>
      <button type="button" class="scoreboard-close" aria-label="점수판 닫기">×</button>
    </div>
    <div class="scoreboard-modes" role="group" aria-label="집계 방식">
      <button type="button" data-mode="team" aria-pressed="true">팀 순위</button>
      <button type="button" data-mode="individual" aria-pressed="false">개인 순위</button>
    </div>
    <p class="scoreboard-status" role="status"></p>
    <div class="scoreboard-scroll">
      <table>
        <caption class="sr-only">공동 순위와 누적 점수</caption>
        <thead><tr><th scope="col">순위</th><th scope="col" class="standing-name">팀</th><th scope="col">점수</th></tr></thead>
        <tbody></tbody>
      </table>
    </div>
    <p class="scoreboard-help">동점은 공동 순위로 표시합니다.</p>
  `;
  const close = dialog.querySelector('.scoreboard-close');
  const modes = dialog.querySelectorAll('[data-mode]');
  for (const button of modes) {
    button.addEventListener('click', () => {
      mode = button.dataset.mode;
      for (const item of modes) item.setAttribute('aria-pressed', String(item === button));
      if (latestState) update(latestState);
      dialog.querySelector('.scoreboard-scroll').scrollTop = 0;
    });
  }
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => {
    document.body.classList.remove('modal-open');
    trigger.focus();
  });
  function open() {
    if (dialog.open) return;
    dialog.showModal();
    document.body.classList.add('modal-open');
    close.focus();
  }

  function update(state) {
    latestState = state;
    const isIndividual = mode === 'individual';
    const label = isIndividual ? '개인' : '팀';
    const standings = isIndividual ? state.individualScoreboard : state.scoreboard;
    dialog.querySelector('#scoreboard-title').textContent =
      state.finalResults || state.phase === 'FINISHED' ? `최종 ${label} 순위` : `${label} 점수판`;
    dialog.querySelector('.standing-name').textContent = isIndividual ? '참가자 (팀)' : '팀';
    const status = dialog.querySelector('.scoreboard-status');
    status.textContent = !standings.length
      ? isIndividual && state.connected
        ? '아직 참가자가 없습니다.'
        : '점수를 불러오는 중입니다.'
      : !state.connected
        ? '연결 끊김 · 마지막으로 받은 점수입니다.'
        : state.finalResults || state.phase === 'FINISHED'
          ? '게임이 종료되었습니다.'
          : `실시간 ${label} 점수`;
    const body = dialog.querySelector('tbody');
    body.replaceChildren();
    for (const team of standings) {
      const mine =
        state.role === 'player' &&
        (isIndividual ? team.playerId === state.playerId : team.teamId === state.teamId);
      const row = createElement('tr', mine ? 'my-team' : '');
      row.dataset.team = team.teamId;
      row.append(createElement('td', 'team-rank', String(team.rank)));
      const name = createElement(
        'th',
        '',
        isIndividual ? `${team.nickname} (${teamName(team.teamId)})` : team.teamName,
      );
      name.scope = 'row';
      if (mine) name.append(createElement('span', 'my-team-label', isIndividual ? '나' : '내 팀'));
      row.append(
        name,
        createElement('td', 'team-score', `${team.score.toLocaleString('ko-KR')}점`),
      );
      body.append(row);
    }
  }
  return { trigger, dialog, update };
}
