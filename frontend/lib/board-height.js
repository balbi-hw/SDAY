/** Match the chat card to the actual board height, including fonts and window resizing. */
export function syncBoardHeight(board, workspace) {
  const update = () => {
    const height = board.getBoundingClientRect().height;
    if (height > 0) workspace.style.setProperty('--board-height', `${height}px`);
  };
  update();
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
  observer?.observe(board);
  window.addEventListener('resize', update);
  return () => {
    observer?.disconnect();
    window.removeEventListener('resize', update);
  };
}
