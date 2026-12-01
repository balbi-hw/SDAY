/** 사용자 입력을 HTML로 해석하지 않고 텍스트로 표시한다. */
export function createElement(tag, className = '', text) {
  const element = document.createElement(tag);
  element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

export function createButton(text, className, onClick, disabled = false) {
  const button = createElement('button', className, text);
  button.type = 'button';
  button.disabled = disabled;
  button.addEventListener('click', onClick);
  return button;
}
