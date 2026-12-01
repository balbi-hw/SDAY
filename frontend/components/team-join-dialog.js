import { createElement } from '../lib/dom.js';
import { teamName } from '../live-state.js';

export function createTeamJoinDialog({ canJoin, onConfirm }) {
  let selection;
  let submitting = false;
  const dialog = createElement('dialog', 'final-confirm-dialog team-join-dialog');
  dialog.setAttribute('aria-labelledby', 'team-join-title');
  dialog.setAttribute('aria-modal', 'true');
  dialog.innerHTML = `
    <span class="eyebrow">CONFIRM TEAM</span>
    <h2 id="team-join-title">선택한 팀으로 입장할까요?</h2>
    <p class="team-join-summary"></p>
    <p><strong>입장 후에는 팀을 변경할 수 없습니다.</strong><br>소속 팀이 맞는지 다시 확인해 주세요.</p>
    <p class="team-join-error" role="alert"></p>
    <div class="final-confirm-actions">
      <button type="button" class="secondary team-join-cancel">취소</button>
      <button type="button" class="primary team-join-confirm">확인하고 입장</button>
    </div>
  `;
  const cancel = dialog.querySelector('.team-join-cancel');
  const confirm = dialog.querySelector('.team-join-confirm');
  const error = dialog.querySelector('.team-join-error');
  cancel.addEventListener('click', () => {
    if (!submitting) dialog.close();
  });
  dialog.addEventListener('cancel', (event) => {
    if (submitting) event.preventDefault();
  });
  dialog.addEventListener('close', () => {
    const hasModal = Boolean(document.querySelector('dialog[open]'));
    document.body.classList.toggle('modal-open', hasModal);
    if (!hasModal)
      (document.querySelector('#answer') ?? document.querySelector('.join-form button'))?.focus();
  });
  confirm.addEventListener('click', async () => {
    if (submitting || !selection || !canJoin()) return;
    submitting = true;
    cancel.disabled = confirm.disabled = true;
    confirm.textContent = '입장 중…';
    error.textContent = '';
    try {
      const joined = await onConfirm(selection.nickname, selection.teamId);
      if (joined) dialog.close();
      else error.textContent = '입장하지 못했습니다. 연결 상태와 닉네임을 확인해 주세요.';
    } finally {
      submitting = false;
      cancel.disabled = confirm.disabled = false;
      confirm.textContent = '확인하고 입장';
    }
  });
  return {
    dialog,
    ask(nickname, teamId) {
      if (submitting || dialog.open || !canJoin()) return;
      selection = { nickname, teamId };
      dialog.querySelector('.team-join-summary').textContent = `${teamName(teamId)} · ${nickname}`;
      error.textContent = '';
      dialog.showModal();
      document.body.classList.add('modal-open');
      cancel.focus();
    },
    update() {
      if (dialog.open && !submitting && !canJoin()) dialog.close();
    },
  };
}
