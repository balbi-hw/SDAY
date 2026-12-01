import { createElement } from './dom.js';

// Quiz clips and background music share the iframe API and its single ready callback.
const pendingByWindow = new WeakMap();

export function loadYouTubeAPI(win = document.defaultView) {
  if (win.YT?.Player) return Promise.resolve(win.YT);
  const pending = pendingByWindow.get(win);
  if (pending) return pending;
  const promise = new Promise((resolve, reject) => {
    win.onYouTubeIframeAPIReady = () => resolve(win.YT);
    const script = createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.onerror = () => {
      script.remove();
      pendingByWindow.delete(win);
      reject(new Error('YouTube API 로딩 실패'));
    };
    win.document.head.append(script);
  });
  pendingByWindow.set(win, promise);
  return promise;
}
