import { createElement, createButton } from '../lib/dom.js';
import { teamName } from '../live-state.js';

/** A host confirmation followed by the server-frozen public podium. */
export function createFinalResultsDialog({ onConfirm, onBonus, beforeAnnouncement = () => {} }) {
  let lastPresentedId = null;
  let opener;
  let submitting = false;
  let bonusSeen = false;
  const confirmation = createElement('dialog', 'final-confirm-dialog');
  confirmation.setAttribute('aria-labelledby', 'final-confirm-title');
  confirmation.setAttribute('aria-modal', 'true');
  confirmation.innerHTML = `
    <span class="eyebrow">CONFIRM RESULTS</span>
    <h2 id="final-confirm-title">결과를 확정할까요?</h2>
    <p>확정 시점의 팀·개인 1·2·3등을 모든 사용자 화면에 발표합니다.</p>
    <p><strong>본 게임 결과를 확정하며 이후 팀 및 개인 점수는 변경되지 않습니다.</strong><br>진행 중인 문제와 공개 카운트다운도 종료됩니다.</p>
    <p class="final-confirm-error" role="alert"></p>
    <div class="final-confirm-actions"><button type="button" class="secondary final-cancel">취소</button><button type="button" class="primary final-confirm">결과 확정</button></div>
  `;
  const announcement = createElement('dialog', 'final-results-dialog');
  announcement.setAttribute('aria-labelledby', 'final-results-title');
  announcement.setAttribute('aria-modal', 'true');
  announcement.innerHTML = `
    <div class="scoreboard-heading"><div><span class="eyebrow">THE WINNERS</span><h2 id="final-results-title">최종 결과 발표</h2></div><button type="button" class="scoreboard-close" aria-label="결과 팝업 닫기">×</button></div>
    <p class="final-results-intro">함께해주신 모든 참가자에게 감사합니다.</p>
    <h3 class="podium-title">팀 순위</h3>
    <div class="podium-list team-podium"></div>
    <h3 class="podium-title">개인 순위</h3>
    <div class="podium-list individual-podium"></div>
    <p class="scoreboard-help">동점은 공동 순위로 표시하며 개인 0점은 수상에서 제외합니다.</p>
  `;
  const bonusButton = createButton('보너스 게임 진입', 'primary bonus-start', () => onBonus?.());
  bonusButton.hidden = true;
  announcement.append(bonusButton);
  const viewButton = createButton('확정 결과 보기', 'logout-button', () => openAnnouncement());
  viewButton.hidden = true;
  const cancel = confirmation.querySelector('.final-cancel');
  const confirm = confirmation.querySelector('.final-confirm');
  const error = confirmation.querySelector('.final-confirm-error');
  cancel.addEventListener('click', () => {
    if (!submitting) confirmation.close();
  });
  confirmation.addEventListener('cancel', (event) => {
    if (submitting) event.preventDefault();
  });
  confirm.addEventListener('click', async () => {
    if (submitting) return;
    submitting = true;
    cancel.disabled = confirm.disabled = true;
    confirm.textContent = '확정 중…';
    error.textContent = '';
    try {
      const response = await onConfirm();
      if (!response)
        throw new Error('결과를 확정하지 못했습니다. 연결 상태를 확인하고 다시 시도해주세요.');
      if (confirmation.open) confirmation.close();
    } catch (reason) {
      error.textContent = reason.message;
    } finally {
      submitting = false;
      cancel.disabled = confirm.disabled = false;
      confirm.textContent = '결과 확정';
    }
  });
  announcement
    .querySelector('.scoreboard-close')
    .addEventListener('click', () => announcement.close());
  announcement.addEventListener('click', (event) => {
    if (event.target === announcement) announcement.close();
  });
  for (const dialog of [confirmation, announcement]) {
    dialog.addEventListener('close', () => {
      document.body.classList.toggle('modal-open', Boolean(document.querySelector('dialog[open]')));
      if (!document.querySelector('dialog[open]'))
        (opener?.isConnected
          ? opener
          : document.querySelector('.final-results-button') || viewButton
        ).focus();
    });
  }
  function openAnnouncement() {
    if (announcement.open) return;
    beforeAnnouncement();
    if (confirmation.open) confirmation.close();
    announcement.showModal();
    document.body.classList.add('modal-open');
    announcement.querySelector('.scoreboard-close').focus();
  }
  return {
    confirmation,
    announcement,
    viewButton,
    ask(trigger) {
      if (confirmation.open || submitting) return;
      opener = trigger;
      error.textContent = '';
      confirmation.showModal();
      document.body.classList.add('modal-open');
      cancel.focus();
    },
    update(state, hasBonus = false) {
      const results = state.finalResults;
      if (!results) return;
      if (state.bonusGame && !bonusSeen && announcement.open) announcement.close();
      bonusSeen = Boolean(state.bonusGame);
      bonusButton.hidden = !hasBonus || state.role !== 'host' || state.bonusGame;
      bonusButton.disabled = !state.connected || state.busy || state.phase !== 'FINISHED';
      viewButton.hidden = false;
      for (const [selector, standings, individual] of [
        ['.team-podium', results.podium, false],
        ['.individual-podium', results.individualPodium ?? [], true],
      ]) {
        const list = announcement.querySelector(selector);
        list.replaceChildren();
        for (const rank of [1, 2, 3]) {
          const group = createElement('section', `podium-group podium-rank-${rank}`);
          group.append(createElement('h3', '', `${rank}등`));
          const teams = standings.filter((team) => team.rank === rank);
          if (!teams.length)
            group.append(createElement('p', 'podium-empty', '해당 순위의 수상자가 없습니다.'));
          for (const team of teams) {
            const row = createElement('div', 'podium-team');
            row.dataset.team = team.teamId;
            const name = createElement(
              'strong',
              '',
              individual ? `${team.nickname} (${teamName(team.teamId)})` : team.teamName,
            );
            if (
              state.role === 'player' &&
              (individual ? team.playerId === state.playerId : team.teamId === state.teamId)
            )
              name.append(createElement('span', 'my-team-label', individual ? '나' : '내 팀'));
            row.append(name, createElement('span', '', `${team.score.toLocaleString('ko-KR')}점`));
            group.append(row);
          }
          list.append(group);
        }
      }
      if (state.bonusGame && results.confirmationId !== lastPresentedId) {
        lastPresentedId = results.confirmationId;
      } else if (results.confirmationId !== lastPresentedId) {
        lastPresentedId = results.confirmationId;
        openAnnouncement();
      }
    },
  };
}
