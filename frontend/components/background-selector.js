import { createButton, createElement } from '../lib/dom.js';

const BACKGROUNDS = [
  '기본',
  '고양이와 비둘기',
  '겨울 숲',
  '고양이 밈',
  '강아지 밈',
  '소화기 밈',
  '카페 고양이',
  '그림자 고양이',
];
const STORAGE_KEY = 'quiz.background';

export function createBackgroundSelector() {
  const root = document.documentElement;
  const win = document.defaultView;
  const element = createElement('div', 'background-switcher');
  element.setAttribute('role', 'group');
  element.setAttribute('aria-label', '배경화면 변경');
  const label = createElement('span', 'background-switcher-label');
  label.setAttribute('aria-live', 'polite');
  let index = 0;
  try {
    const saved = Number(win.localStorage.getItem(STORAGE_KEY));
    if (Number.isInteger(saved) && saved >= 0 && saved < BACKGROUNDS.length) index = saved;
  } catch {
    /* Keep the default if storage is unavailable. */
  }

  function apply() {
    root.dataset.background = String(index);
    root.toggleAttribute('data-photo-background', index !== 0);
    label.textContent = `배경 ${index + 1} / ${BACKGROUNDS.length}`;
    label.title = BACKGROUNDS[index];
    try {
      win.localStorage.setItem(STORAGE_KEY, String(index));
    } catch {
      /* In-memory selection still works. */
    }
  }

  function move(direction) {
    index = (index + direction + BACKGROUNDS.length) % BACKGROUNDS.length;
    apply();
  }

  const previous = createButton('<', 'background-arrow', () => move(-1));
  previous.setAttribute('aria-label', '이전 배경');
  const next = createButton('>', 'background-arrow', () => move(1));
  next.setAttribute('aria-label', '다음 배경');
  element.append(previous, label, next);
  apply();
  return { element };
}
