import { createButton, createElement } from '../lib/dom.js';
import { loadYouTubeAPI } from '../lib/youtube-api.js';

const VIDEO_ID = 'E0Zy1EYg_Po';

export function createHostBackgroundMusic() {
  const panel = createElement('section', 'background-music-panel card');
  panel.hidden = true;
  panel.setAttribute('aria-label', '진행자 배경음악 플레이어');
  const status = createElement('p', 'muted');
  status.setAttribute('role', 'status');
  const video = createElement('div', 'background-music-video');
  const original = createElement('a', '', 'YouTube 원본');
  original.href = `https://www.youtube.com/watch?v=${VIDEO_ID}`;
  original.target = '_blank';
  original.rel = 'noopener noreferrer';
  panel.append(createElement('strong', '', '배경음악'), status, video, original);
  let enabled = false;
  let suspended = false;
  let player = null;
  let ready = false;
  let generation = 0;

  const button = createButton('배경음악 OFF', 'secondary background-music-toggle', () => {
    if (enabled) stop();
    else start();
  });
  button.setAttribute('aria-pressed', 'false');

  function updateButton() {
    button.setAttribute('aria-pressed', String(enabled));
    button.textContent = !enabled
      ? '배경음악 OFF'
      : suspended
        ? '배경음악 ON · 일시정지'
        : '배경음악 ON';
  }

  function syncPlayback() {
    updateButton();
    if (!enabled) return;
    if (suspended) {
      if (ready) player.pauseVideo();
      status.textContent = '노래 퀴즈 재생 중 · 배경음악 일시정지';
    } else {
      if (ready) player.playVideo();
      status.textContent = ready ? '배경음악 반복 재생' : '배경음악 준비 중…';
    }
  }

  function start() {
    if (enabled) return;
    enabled = true;
    const token = ++generation;
    const url = new URL(`https://www.youtube.com/embed/${VIDEO_ID}`);
    url.search = new URLSearchParams({
      autoplay: '0',
      enablejsapi: '1',
      playsinline: '1',
      loop: '1',
      playlist: VIDEO_ID,
      rel: '0',
    });
    const origin = document.defaultView.location.origin;
    if (origin !== 'null') url.searchParams.set('origin', origin);
    const frame = createElement('iframe');
    frame.title = '배경음악 YouTube 플레이어';
    frame.src = url.href;
    frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    video.replaceChildren(frame);
    panel.hidden = false;
    syncPlayback();
    loadYouTubeAPI()
      .then((YT) => {
        if (token !== generation) return;
        player = new YT.Player(frame, {
          events: {
            onReady: (event) => {
              if (token !== generation) return;
              player = event.target;
              ready = true;
              syncPlayback();
            },
            onStateChange: (event) => {
              if (token !== generation) return;
              if (suspended && event.data === YT.PlayerState.PLAYING) event.target.pauseVideo();
            },
            onAutoplayBlocked: () => {
              if (token === generation && !suspended)
                status.textContent =
                  '자동 재생이 차단되었습니다. 아래 플레이어에서 재생을 눌러 주세요.';
            },
            onError: () => {
              if (token === generation)
                status.textContent =
                  '배경음악 재생을 확인해 주세요. YouTube 원본에서 확인할 수 있습니다.';
            },
          },
        });
      })
      .catch(() => {
        if (token === generation)
          status.textContent = '배경음악 초기화 실패 · OFF 후 다시 ON 해 주세요.';
      });
  }

  function stop() {
    generation += 1;
    enabled = false;
    ready = false;
    player?.destroy();
    player = null;
    video.replaceChildren();
    panel.hidden = true;
    updateButton();
  }

  function setSuspended(next) {
    if (suspended === next) return;
    suspended = next;
    syncPlayback();
  }

  return { button, panel, stop, setSuspended };
}
