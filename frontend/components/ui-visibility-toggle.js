import { createButton } from '../lib/dom.js';

const STORAGE_KEY = 'quiz.uiHidden';

export function createUiVisibilityToggle({ onChange = () => {} } = {}) {
  const root = document.documentElement;
  const win = document.defaultView;
  let hidden = false;
  try {
    hidden = win.localStorage.getItem(STORAGE_KEY) === 'true';
  } catch {
    /* Keep the UI visible if storage is unavailable. */
  }

  function apply() {
    root.toggleAttribute('data-ui-hidden', hidden);
    element.textContent = hidden ? 'UI OFF' : 'UI ON';
    element.setAttribute('aria-pressed', String(!hidden));
    element.title = hidden ? 'UI 다시 표시' : 'UI 숨기기';
  }

  const element = createButton('', 'ui-visibility-toggle', () => {
    hidden = !hidden;
    apply();
    try {
      win.localStorage.setItem(STORAGE_KEY, String(hidden));
    } catch {
      /* The toggle still works without storage. */
    }
    onChange(hidden);
  });
  element.setAttribute('aria-label', 'UI 표시');
  apply();

  return {
    element,
    get hidden() {
      return hidden;
    },
  };
}
