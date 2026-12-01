import { createButton, createElement } from '../lib/dom.js';
import { roundWinner } from '../lib/answer-celebration.js';
import { loadYouTubeAPI } from '../lib/youtube-api.js';

// const LABELS = ['1단계 · 전주', '2단계 · 중간 힌트', '3단계 · 핵심 힌트'];

export function createHostMusicPlayer({ onPlaybackChange = () => {}, autoPlay = true } = {}) {
  const element = createElement('section', 'host-music-panel card');
  element.hidden = true;
  element.setAttribute('aria-label', '진행자 전용 음악 재생');
  const controls = createElement('div', 'host-music-controls');
  const buttons = createElement('div', 'host-music-hints');
  const status = createElement('p', 'muted');
  status.setAttribute('role', 'status');
  const playerPanel = createElement('section', 'host-music-player-panel card');
  playerPanel.hidden = true;
  playerPanel.setAttribute('aria-label', 'YouTube 대체 플레이어');
  const playerHeader = createElement('div', 'host-music-player-heading');
  const boardLink = createElement('a', '', '퀴즈 화면으로 이동 ↑');
  boardLink.href = '#quiz-main';
  const fallback = createElement('a', 'host-music-fallback', 'YouTube에서 원본 열기');
  fallback.target = '_blank';
  fallback.rel = 'noopener noreferrer';
  const video = createElement('div', 'host-music-video');
  const audioBank = createElement('div');
  audioBank.hidden = true;
  const audioByUrl = new Map();
  let preparedCatalog;
  let activeKey = null;
  let clip = null;
  let currentAudio = null;
  let cleanupAudio = null;
  let cleanupYouTube = null;
  let playbackActive = false;
  let generation = 0;
  let startPrepared = null;
  let retryYouTube = null;
  let autoStarted = false;

  function hintsFor(item) {
    return item.hints?.length ? item.hints : [item];
  }

  function loopFor(item) {
    const start = Math.max(0, hintsFor(item).at(-1).startSeconds - 10);
    return item.loopHint ?? { startSeconds: start, endSeconds: start + 20 };
  }

  // Preload local snippets before a music round opens.
  function preload(clips) {
    if (preparedCatalog === clips) return;
    preparedCatalog = clips;
    for (const item of Object.values(clips)) {
      for (const hint of [...hintsFor(item), loopFor(item)]) {
        if (!hint.audioUrl || audioByUrl.has(hint.audioUrl)) continue;
        const audio = createElement('audio');
        audio.preload = 'auto';
        audio.src = hint.audioUrl;
        audioBank.append(audio);
        audioByUrl.set(hint.audioUrl, audio);
      }
    }
    // Warm up the API before any countdown, but never start playback here.
    if (autoPlay && Object.values(clips).some((item) => !loopFor(item).audioUrl))
      loadYouTubeAPI().catch(() => {});
  }

  function setPlaybackActive(next) {
    if (playbackActive === next) return;
    playbackActive = next;
    onPlaybackChange(next);
  }

  function stop(keepBackgroundPaused = false) {
    generation += 1;
    startPrepared = null;
    retryYouTube = null;
    cleanupAudio?.();
    cleanupAudio = null;
    cleanupYouTube?.();
    cleanupYouTube = null;
    if (currentAudio) {
      currentAudio.loop = false;
      currentAudio.pause();
      currentAudio.currentTime = 0;
      currentAudio = null;
    }
    video.replaceChildren();
    playerPanel.hidden = true;
    playerPanel.classList.remove('is-preparing');
    stopButton.disabled = true;
    for (const button of buttons.children) button.setAttribute('aria-pressed', 'false');
    if (!keepBackgroundPaused) setPlaybackActive(false);
  }

  function playYouTube(hint, repeat = false, prepareOnly = false) {
    const token = generation;
    const url = new URL('https://www.youtube.com/embed/' + clip.videoId);
    url.search = new URLSearchParams({
      start: String(hint.startSeconds),
      end: String(hint.endSeconds),
      autoplay: repeat ? '0' : '1',
      playsinline: '1',
      rel: '0',
    });
    if (repeat) {
      url.searchParams.set('enablejsapi', '1');
      const origin = document.defaultView.location.origin;
      if (origin !== 'null') url.searchParams.set('origin', origin);
    }
    const frame = createElement('iframe');
    frame.title = 'YouTube 공식 플레이어';
    frame.src = url.href;
    frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    video.replaceChildren(frame);
    fallback.href =
      'https://www.youtube.com/watch?v=' + clip.videoId + '&t=' + hint.startSeconds + 's';
    // Keep the embedded player mounted at its normal size while it is silently cued.
    playerPanel.hidden = false;
    playerPanel.classList.toggle('is-preparing', prepareOnly);
    const playingLabel =
      'YouTube 대체 재생 · ' +
      (hint.endSeconds - hint.startSeconds) +
      '초' +
      (repeat ? ' 반복' : '');
    status.textContent = prepareOnly ? '음악 준비 중…' : playingLabel;
    if (!repeat) return;
    const segment = {
      videoId: clip.videoId,
      startSeconds: hint.startSeconds,
      endSeconds: hint.endSeconds,
    };
    let readyPlayer = null;
    let startRequested = !prepareOnly;
    const start = (player) => {
      if (token !== generation) return;
      // Explicitly load the requested segment at reveal, including its end boundary.
      player.loadVideoById(segment);
    };
    retryYouTube = () => {
      if (token !== generation || !startRequested || !readyPlayer) return false;
      status.textContent = playingLabel;
      start(readyPlayer);
      return true;
    };
    if (prepareOnly) {
      startPrepared = () => {
        if (token !== generation) return;
        startRequested = true;
        playerPanel.hidden = false;
        playerPanel.classList.remove('is-preparing');
        status.textContent = playingLabel;
        if (readyPlayer) start(readyPlayer);
      };
    }
    loadYouTubeAPI()
      .then((YT) => {
        if (token !== generation) return;
        const restart = (event) => {
          if (token === generation) event.target.loadVideoById(segment);
        };
        const player = new YT.Player(frame, {
          events: {
            onReady: (event) => {
              if (token !== generation) return;
              readyPlayer = event.target;
              if (startRequested) start(readyPlayer);
              else if (typeof readyPlayer.cueVideoById === 'function') {
                readyPlayer.cueVideoById(segment);
              }
            },
            onStateChange: (event) => {
              if (startRequested && event.data === YT.PlayerState.ENDED) restart(event);
            },
            onAutoplayBlocked: () => {
              if (token === generation && startRequested)
                status.textContent =
                  '자동 재생이 차단되었습니다. 하단 플레이어에서 재생을 눌러 주세요.';
            },
            onError: () => {
              if (token === generation) {
                retryYouTube = null;
                status.textContent =
                  '음악을 불러오지 못했습니다. 재생 버튼으로 다시 시도해 주세요.';
              }
            },
          },
        });
        cleanupYouTube = () => player.destroy();
      })
      .catch(() => {
        if (token === generation) {
          startPrepared = null;
          retryYouTube = null;
          status.textContent = '반복 재생 초기화 실패 · 다시 재생 버튼을 눌러 주세요.';
        }
      });
  }

  function play(hint, index, repeat = false) {
    if (!clip || !activeKey) return;
    stop(true);
    setPlaybackActive(true);
    const token = generation;
    const duration = hint.endSeconds - hint.startSeconds;
    const offset = hint.audioOffset ?? 0;
    buttons.children[index].setAttribute('aria-pressed', 'true');
    stopButton.disabled = false;
    const audio = audioByUrl.get(hint.audioUrl);
    if (!audio) return playYouTube(hint, repeat);

    currentAudio = audio;
    audio.loop = repeat;
    let timer;
    const complete = () => {
      if (token !== generation) return;
      if (repeat) {
        audio.currentTime = offset;
        Promise.resolve(audio.play()).catch(onError);
        return;
      }
      stop();
      status.textContent = '재생 완료 · 다시 듣거나 다음 힌트를 선택하세요.';
    };
    const onTime = () => {
      if (audio.currentTime >= offset + duration) complete();
    };
    const onPlaying = () => {
      clearTimeout(timer);
      if (repeat) return;
      timer = setTimeout(complete, Math.max(0, offset + duration - audio.currentTime) * 1000);
    };
    const onWaiting = () => clearTimeout(timer);
    const onError = () => {
      if (token !== generation) return;
      stop(true);
      buttons.children[index].setAttribute('aria-pressed', 'true');
      stopButton.disabled = false;
      playYouTube(hint, repeat);
    };
    cleanupAudio = () => {
      clearTimeout(timer);
      audio.removeEventListener('ended', complete);
      audio.removeEventListener('timeupdate', onTime);
      audio.removeEventListener('playing', onPlaying);
      audio.removeEventListener('waiting', onWaiting);
      audio.removeEventListener('error', onError);
    };
    audio.addEventListener('ended', complete);
    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('playing', onPlaying);
    audio.addEventListener('waiting', onWaiting);
    audio.addEventListener('error', onError);
    audio.currentTime = offset;
    status.textContent = '로컬 음원 재생 · ' + duration + '초' + (repeat ? ' 반복' : '');
    try {
      if (audio.error) onError();
      else Promise.resolve(audio.play()).catch(onError);
    } catch {
      onError();
    }
  }

  const stopButton = createButton(
    '정지',
    'secondary',
    () => {
      stop();
      status.textContent = '재생을 정지했습니다.';
    },
    true,
  );
  controls.append(buttons, stopButton);
  element.append(createElement('strong', '', '음악 힌트'), controls, status);
  // Keep preloaded audio mounted independently of the re-rendered question overlay.
  playerHeader.append(
    createElement('strong', '', '진행자 전용 · YouTube 대체 플레이어'),
    fallback,
    boardLink,
  );
  playerPanel.append(playerHeader, video, audioBank);

  function update(state, clips = {}) {
    if (state.role === 'host') preload(clips);
    const winner = roundWinner(state);
    const canPlay = state.role === 'host' && state.connected;
    const visible = state.phase === 'OPEN' || (winner && !state.resultCollapsed);
    const preparing = autoPlay && ['READY', 'COUNTDOWN'].includes(state.phase);
    const questionId = state.musicQuestionId ?? state.selected?.id;
    const next = canPlay && (visible || preparing) ? clips[questionId] : null;
    // Keep the same playback session while the question changes to its winner screen.
    const nextKey = next ? state.roundId + (preparing ? 1 : 0) + ':' + questionId : null;
    if (nextKey === activeKey) {
      if (autoPlay && state.phase === 'OPEN' && clip && !autoStarted) beginAutomatic();
      return;
    }
    stop();
    activeKey = nextKey;
    clip = next;
    autoStarted = false;
    element.hidden = !clip;
    buttons.replaceChildren();
    if (!clip) return;
    /* 기존 3단계 힌트 버튼 (필요 시 복원)
    const hints = hintsFor(clip);
    hints.forEach((hint, index) => {
      const label = hints.length === 3 ? LABELS[index] : '구간 재생';
      const button = createButton(
        label + ' (' + (hint.endSeconds - hint.startSeconds) + '초)',
        'primary',
        () => play(hint, index),
      );
      button.setAttribute('aria-pressed', 'false');
      buttons.append(button);
    });
    */
    const loop = loopFor(clip);
    const button = createButton(
      `${loop.endSeconds - loop.startSeconds}초 반복 재생`,
      'primary',
      () => {
        if (!retryYouTube?.()) play(loop, 0, true);
      },
    );
    button.setAttribute('aria-pressed', 'false');
    buttons.append(button);
    status.textContent = `${loop.startSeconds}~${loop.endSeconds}초 구간을 반복 재생합니다.`;
    if (autoPlay && preparing) {
      status.textContent = '카운트다운 동안 음악을 준비합니다…';
      if (!audioByUrl.has(loop.audioUrl)) playYouTube(loop, true, true);
    } else if (autoPlay && state.phase === 'OPEN') beginAutomatic();
  }

  function beginAutomatic() {
    autoStarted = true;
    if (startPrepared) {
      setPlaybackActive(true);
      buttons.children[0].setAttribute('aria-pressed', 'true');
      stopButton.disabled = false;
      startPrepared();
      startPrepared = null;
    } else play(loopFor(clip), 0, true);
  }

  return { element, playerPanel, update, stop };
}
