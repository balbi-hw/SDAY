import { createElement } from '../lib/dom.js';

/** Confirm board metadata without fetching or rendering the unrevealed question. */
export function createQuestionStartDialog({ onConfirm, canStart }) {
  let selected;
  let submitting = false;
  const dialog = createElement('dialog', 'final-confirm-dialog question-start-dialog');
  dialog.setAttribute('aria-labelledby', 'question-start-title');
  dialog.setAttribute('aria-modal', 'true');
  dialog.innerHTML = `
    <span class="eyebrow">START QUESTION</span>
    <h2 id="question-start-title">이 문제를 시작할까요?</h2>
    <p class="question-start-summary"></p>
    <p>확인하면 3초 카운트다운 후 모든 사용자에게 문제가 공개됩니다.</p>
    <p class="question-start-error" role="alert"></p>
    <div class="final-confirm-actions">
      <button type="button" class="secondary question-start-cancel">취소</button>
      <button type="button" class="primary question-start-confirm">확인하고 시작</button>
    </div>
  `;
  const cancel = dialog.querySelector('.question-start-cancel');
  const confirm = dialog.querySelector('.question-start-confirm');
  const error = dialog.querySelector('.question-start-error');
  cancel.addEventListener('click', () => {
    if (!submitting) dialog.close();
  });
  dialog.addEventListener('cancel', (event) => {
    if (submitting) event.preventDefault();
  });
  dialog.addEventListener('close', () => {
    document.body.classList.toggle('modal-open', Boolean(document.querySelector('dialog[open]')));
    if (!document.querySelector('dialog[open]') && selected) {
      [...document.querySelectorAll('.question-tile')]
        .find((tile) => tile.dataset.questionId === selected.id)
        ?.focus();
    }
  });
  confirm.addEventListener('click', async () => {
    if (submitting || !selected) return;
    if (!canStart(selected)) {
      dialog.close();
      return;
    }
    submitting = true;
    cancel.disabled = confirm.disabled = true;
    confirm.textContent = '시작 중…';
    try {
      const response = await onConfirm(selected);
      if (!response)
        throw new Error('문제를 시작하지 못했습니다. 연결 상태를 확인하고 다시 시도해주세요.');
      if (dialog.open) dialog.close();
    } catch (reason) {
      error.textContent = reason.message;
    } finally {
      submitting = false;
      cancel.disabled = confirm.disabled = false;
      confirm.textContent = '확인하고 시작';
    }
  });
  return {
    dialog,
    ask(question, categoryName) {
      if (submitting || dialog.open || !canStart(question)) return;
      selected = question;
      error.textContent = '';
      dialog.querySelector('.question-start-summary').textContent =
        `${categoryName} · ${question.number}번 문제${['BONUS', 'PRACTICE'].includes(question.categoryId) ? '' : ` · ${question.points}점`}`;
      dialog.showModal();
      document.body.classList.add('modal-open');
      cancel.focus();
    },
    update() {
      if (dialog.open && !submitting && !canStart(selected)) dialog.close();
    },
  };
}
