import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';

test('message reactions include four choices and chat cooldown preserves the draft', async () => {
  const dom = new JSDOM('<body></body>', {pretendToBeVisual:true});
  globalThis.document = dom.window.document;
  globalThis.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
  const {createChatPanel} = await import('../frontend/components/chat-panel.js');
  const {updateReactionBars} = await import('../frontend/components/message-reactions.js');
  const {createLiveState, applyReaction, setChatCooldown, remainingChatCooldown} = await import('../frontend/live-state.js');
  const sent = [];
  const reacted = [];
  const props = {enabled:true, inputEnabled:true, mode:'CHAT', onSubmit:text=>sent.push(text),
    recentChats:[{messageId:'m1',playerId:'p2',nickname:'참가자',message:'안녕하세요'}]};
  const state = Object.assign(createLiveState('player'), {playerId:'p1',connected:true});
  const panel = createChatPanel(props);
  document.body.append(panel);
  try {
    updateReactionBars(document,state,(...args)=>reacted.push(args));
    const buttons = [...panel.querySelectorAll('.reaction-button')];
    assert.deepEqual(buttons.map(button=>button.dataset.kind), ['UP','DOWN','HEART','SKULL']);
    assert.equal(buttons[3].querySelector('img').getAttribute('src'),'/reaction-skull.jpg');
    panel.querySelector('#answer').value = '작성 중인 메시지';
    for (const button of buttons) button.click();
    assert.deepEqual(reacted, [['m1','UP'],['m1','DOWN'],['m1','HEART'],['m1','SKULL']]);
    assert.deepEqual(sent, []);
    assert.equal(panel.querySelector('#answer').value, '작성 중인 메시지');
    assert.match(panel.querySelector('.answer-form p').textContent,/0\.1초 간격/);
    applyReaction(state,{messageId:'m1',counts:{SKULL:2},mine:'SKULL'});
    updateReactionBars(document,state,(...args)=>reacted.push(args));
    assert.equal(buttons[3].querySelector('.reaction-count').textContent,'2');
    assert.equal(buttons[3].getAttribute('aria-pressed'),'true');
    applyReaction(state,{messageId:'m1',counts:{},mine:null});
    updateReactionBars(document,state,()=>{});
    assert.equal(buttons[3].getAttribute('aria-pressed'),'false');
    setChatCooldown(state,20000);
    assert.equal(remainingChatCooldown(state),20);
    createChatPanel({...props, cooldownSeconds:20, existingPanel:panel});
    assert(panel.querySelector('.send').disabled);
    assert.match(panel.querySelector('.answer-form p').textContent,/20초 후/);
    panel.querySelector('form').dispatchEvent(new dom.window.Event('submit',{cancelable:true}));
    assert.deepEqual(sent,[]);
    createChatPanel({...props, existingPanel:panel});
    assert(!panel.querySelector('.send').disabled);
    assert.equal(panel.querySelectorAll('.reaction-button').length,4);
    assert.equal(panel.querySelector('#answer').value,'작성 중인 메시지');
  } finally { dom.window.close(); }
});

test('background selection cycles through eight themes and is saved per browser', async () => {
  const first = new JSDOM('<body></body>', {url:'http://localhost:3000/player'});
  const second = new JSDOM('<body></body>', {url:'http://localhost:3000/player'});
  const {createBackgroundSelector} = await import('../frontend/components/background-selector.js');
  try {
    globalThis.document = first.window.document;
    const ui = createBackgroundSelector();
    const root = document.documentElement;
    assert.equal(root.dataset.background,'0');
    assert.equal(root.hasAttribute('data-photo-background'),false);
    const [previous,next] = ui.element.querySelectorAll('button');
    previous.click();
    assert.equal(root.dataset.background,'7');
    assert.equal(root.hasAttribute('data-photo-background'),true);
    next.click();
    assert.equal(root.dataset.background,'0');
    for (let i=1;i<=7;i++) {
      next.click();
      assert.equal(root.dataset.background,String(i));
      assert.equal(ui.element.querySelector('.background-switcher-label').textContent,`배경 ${i+1} / 8`);
    }
    const restored = createBackgroundSelector();
    assert.equal(restored.element.querySelector('.background-switcher-label').textContent,'배경 8 / 8');
    globalThis.document = second.window.document;
    const other = createBackgroundSelector();
    assert.equal(second.window.document.documentElement.dataset.background,'0');
    other.element.querySelectorAll('button')[1].click();
    assert.equal(root.dataset.background,'7');
    assert.equal(second.window.document.documentElement.dataset.background,'1');
  } finally {first.window.close();second.window.close();}
});

test('UI visibility is reversible and remembered independently per browser', async () => {
  const first = new JSDOM('<body></body>', {url:'http://localhost:3000/player'});
  const second = new JSDOM('<body></body>', {url:'http://localhost:3000/player'});
  const {createUiVisibilityToggle} = await import('../frontend/components/ui-visibility-toggle.js');
  const changes = [];
  try {
    globalThis.document = first.window.document;
    const ui = createUiVisibilityToggle({onChange:hidden=>changes.push(hidden)});
    const root = document.documentElement;
    assert.equal(ui.hidden,false);
    assert.equal(ui.element.textContent,'UI ON');
    assert.equal(ui.element.getAttribute('aria-pressed'),'true');
    ui.element.click();
    assert.equal(ui.hidden,true);
    assert(root.hasAttribute('data-ui-hidden'));
    assert.equal(ui.element.textContent,'UI OFF');
    const restored = createUiVisibilityToggle();
    assert.equal(restored.hidden,true);
    globalThis.document = second.window.document;
    const other = createUiVisibilityToggle();
    assert.equal(other.hidden,false);
    assert(!document.documentElement.hasAttribute('data-ui-hidden'));
    ui.element.click();
    assert(!root.hasAttribute('data-ui-hidden'));
    assert.equal(ui.element.textContent,'UI ON');
    assert.deepEqual(changes,[true,false]);
  } finally {first.window.close();second.window.close();}
});

test('host background music toggles and pauses while a quiz clip plays', async () => {
  const dom = new JSDOM('<body></body>', {url:'http://localhost:3000/host/admin'});
  globalThis.document = dom.window.document;
  const {createHostBackgroundMusic} = await import('../frontend/components/host-background-music.js');
  const {createHostMusicPlayer} = await import('../frontend/components/host-music-player.js');
  const bgm = createHostBackgroundMusic();
  const quiz = createHostMusicPlayer({onPlaybackChange: bgm.setSuspended, autoPlay:false});
  document.body.append(bgm.button,bgm.panel,quiz.element,quiz.playerPanel);
  const players = [];
  dom.window.YT = {PlayerState: {PLAYING:1,ENDED:0},Player: class {
    constructor(frame, config) { this.events = config.events; this.plays=0; this.pauses=0; this.destroyed=false; players.push(this); }
    playVideo() { this.plays++; }
    pauseVideo() { this.pauses++; }
    loadVideoById() {}
    destroy() { this.destroyed=true; }
  }};
  try {
    assert.equal(bgm.panel.hidden,true);
    bgm.button.click();
    const url = new URL(bgm.panel.querySelector('iframe').src);
    assert.equal(url.pathname,'/embed/E0Zy1EYg_Po');
    assert.equal(url.searchParams.get('playlist'),'E0Zy1EYg_Po');
    assert.equal(url.searchParams.get('loop'),'1');
    await Promise.resolve();
    const background = players[0];
    background.events.onReady({target:background});
    assert.equal(background.plays,1);
    const state = {role:'host',connected:true,phase:'OPEN',roundId:1,selected:{id:'C1Q1'}};
    const clips = {C1Q1:{videoId:'ee2mcqcGL_c',startSeconds:5,endSeconds:13}};
    quiz.update(state,clips);
    quiz.element.querySelector('.primary').click();
    assert.equal(background.pauses,1);
    assert.match(bgm.button.textContent,/일시정지/);
    quiz.update({...state,phase:'CLOSED',lastResult:{roundId:1,questionId:'C1Q1',winnerPlayerId:'P1',winnerTeamId:'T1'}},clips);
    assert.equal(background.plays,1);
    quiz.update({...state,phase:'CLOSED',resultCollapsed:true},clips);
    assert.equal(background.plays,2);
    bgm.button.click();
    assert.equal(background.destroyed,true);
    assert.equal(bgm.panel.querySelector('iframe'),null);
    assert.equal(bgm.button.textContent,'배경음악 OFF');
  } finally {bgm.stop();quiz.stop();dom.window.close();}
});

test('host music plays the 20-second loop on request and stops when round closes', async () => {
  const dom = new JSDOM('<body></body>');
  globalThis.document = dom.window.document;
  const { createHostMusicPlayer } = await import('../frontend/components/host-music-player.js');
  const { renderBoardOverlay } = await import('../frontend/components/board-overlay.js');
  const ui = createHostMusicPlayer({autoPlay:false});
  const board = document.createElement('section');
  document.body.append(ui.playerPanel, board);
  const loads = [];
  let playerEvents, destroyed = 0;
  dom.window.YT = {
    PlayerState: {ENDED: 0},
    Player: class {
      constructor(frame, config) { playerEvents = config.events; }
      loadVideoById(segment) { loads.push(segment); }
      destroy() { destroyed++; }
    },
  };
  const clips = { C1Q1: { videoId: 'ee2mcqcGL_c', hints: [
    {startSeconds: 5, endSeconds: 7}, {startSeconds: 20, endSeconds: 24}, {startSeconds: 40, endSeconds: 46},
  ] } };
  const state = { role: 'host', connected: true, phase: 'OPEN', roundId: 1,
    selected: { id: 'C1Q1', categoryId:'C1', number:1, points:100, prompt:'음악 문제' } };
  const catalog = {categories:[{id:'C1',name:'POP송'}]};
  const render = (state) => renderBoardOverlay(board, {state, catalog, musicControls:ui.element});
  try {
    ui.update({ ...state, role: 'player' }, clips);
    assert.equal(ui.element.hidden, true);
    render({ ...state, role: 'player' });
    assert.equal(board.querySelector('.host-music-panel'), null);
    ui.update(state, clips);
    render(state);
    assert.equal(ui.element.hidden, false);
    assert.equal(board.querySelector('.question-preview .host-music-panel'), ui.element);
    assert.equal(ui.playerPanel.querySelector('iframe'), null);
    assert.equal(ui.element.querySelectorAll('.host-music-hints button').length, 1);
    ui.element.querySelector('.primary').click();
    const frame = ui.playerPanel.querySelector('iframe');
    assert.equal(board.querySelector('iframe'), null);
    const url = new URL(frame.src);
    assert.equal(url.pathname, '/embed/ee2mcqcGL_c');
    assert.equal(url.searchParams.get('start'), '30');
    assert.equal(url.searchParams.get('end'), '50');
    await Promise.resolve();
    const target = {loadVideoById: segment => loads.push(segment)};
    playerEvents.onReady({target});
    playerEvents.onStateChange({data: 0, target});
    assert.deepEqual(loads, [{videoId:'ee2mcqcGL_c',startSeconds:30,endSeconds:50},{videoId:'ee2mcqcGL_c',startSeconds:30,endSeconds:50}]);
    ui.update({ ...state }, clips);
    render(state);
    assert.equal(ui.playerPanel.querySelector('iframe'), frame);
    assert.equal(board.querySelector('.question-preview .host-music-panel'), ui.element);
    ui.element.querySelector('.secondary').click();
    assert.equal(ui.playerPanel.querySelector('iframe'), null);
    assert.equal(destroyed, 1);
    playerEvents.onStateChange({data: 0, target});
    assert.equal(loads.length, 2);
    ui.element.querySelector('.primary').click();
    assert.equal(new URL(ui.playerPanel.querySelector('iframe').src).searchParams.get('end'), '50');
    ui.update({ ...state, phase: 'CLOSED' }, clips);
    render({ ...state, phase: 'CLOSED' });
    assert.equal(ui.playerPanel.querySelector('iframe'), null);
    assert.equal(board.querySelector('.host-music-panel'), null);
    assert.equal(ui.element.hidden, true);
  } finally {
    dom.window.close();
  }
});

test('custom music loop ranges override the 20-second default and label', async () => {
  const dom = new JSDOM('<body></body>', {url:'http://localhost:3000/host/admin'});
  globalThis.document = dom.window.document;
  const { createHostMusicPlayer } = await import('../frontend/components/host-music-player.js');
  const ui = createHostMusicPlayer({autoPlay:false});
  const clips = { C1Q5: {videoId:'qQzdAsjWGPg', startSeconds:0,endSeconds:2,
    loopHint:{startSeconds:188,endSeconds:238}} };
  try {
    ui.update({role:'host',connected:true,phase:'OPEN',roundId:1,selected:{id:'C1Q5'}}, clips);
    const button = ui.element.querySelector('.primary');
    assert.equal(button.textContent, '50초 반복 재생');
    button.click();
    const url = new URL(ui.playerPanel.querySelector('iframe').src);
    assert.equal(url.searchParams.get('start'), '188');
    assert.equal(url.searchParams.get('end'), '238');
  } finally {ui.stop();dom.window.close();}
});

test('local music snippets preload and take priority over YouTube; errors fall back', async () => {
  const dom = new JSDOM('<body></body>', {url:'http://localhost:3000/host/admin'});
  globalThis.document = dom.window.document;
  const { createHostMusicPlayer } = await import('../frontend/components/host-music-player.js');
  const ui = createHostMusicPlayer({autoPlay:false});
  document.body.append(ui.playerPanel, ui.element);
  const clips = { C1Q1: {videoId:'ee2mcqcGL_c', loopHint:{startSeconds:30,endSeconds:50,audioUrl:'/api/host/music/C1Q1/loop'}, hints:[
    {startSeconds:0,endSeconds:2},
    {startSeconds:20,endSeconds:24}, {startSeconds:40,endSeconds:46},
  ]} };
  const state = {role:'host',connected:true,phase:'OPEN',roundId:1,selected:{id:'C1Q1'}};
  try {
    ui.update({...state, phase:'LOBBY'}, clips);
    const audio = ui.playerPanel.querySelector('audio');
    assert.equal(audio.preload, 'auto');
    let played = 0, paused = 0;
    audio.play = () => { played++; return Promise.resolve(); };
    audio.pause = () => { paused++; };
    ui.update(state, clips);
    ui.element.querySelector('.primary').click();
    assert.equal(played, 1);
    assert.equal(audio.loop, true);
    assert.equal(ui.playerPanel.querySelector('iframe'), null);
    audio.dispatchEvent(new dom.window.Event('ended'));
    assert.equal(played, 2);
    assert.equal(paused, 0);
    ui.element.querySelector('.primary').click();
    audio.dispatchEvent(new dom.window.Event('error'));
    assert.equal(new URL(ui.playerPanel.querySelector('iframe').src).searchParams.get('end'), '50');
    ui.update({...state, phase:'CLOSED'}, clips);
    assert.equal(ui.playerPanel.querySelector('iframe'), null);
  } finally {
    ui.stop();
    dom.window.close();
  }
});

test('a confirmed music winner keeps the loop until returning to the board', async () => {
  const dom = new JSDOM('<body></body>', {url:'http://localhost:3000/host/admin'});
  globalThis.document = dom.window.document;
  const { createHostMusicPlayer } = await import('../frontend/components/host-music-player.js');
  const ui = createHostMusicPlayer({autoPlay:false});
  document.body.append(ui.playerPanel, ui.element);
  const clips = { C1Q1: {videoId:'ee2mcqcGL_c', hints:[
    {startSeconds:0,endSeconds:2}, {startSeconds:20,endSeconds:24}, {startSeconds:40,endSeconds:46},
  ]} };
  const state = {role:'host',connected:true,phase:'OPEN',roundId:1,selected:{id:'C1Q1'}};
  const solved = {...state,phase:'CLOSED',lastResult:{roundId:1,questionId:'C1Q1',winnerPlayerId:'P1',winnerTeamId:'T1'}};
  try {
    ui.update(state, clips);
    ui.element.querySelector('.primary').click();
    const first = ui.playerPanel.querySelector('iframe');
    ui.update(solved, clips);
    assert.equal(ui.playerPanel.querySelector('iframe'), first);
    assert.equal(new URL(first.src).searchParams.get('start'), '30');
    assert.equal(new URL(first.src).searchParams.get('end'), '50');
    assert.match(ui.element.querySelector('.primary').textContent, /20초 반복/);
    ui.update({...solved}, clips);
    assert.equal(ui.playerPanel.querySelector('iframe'), first);
    ui.update({...solved, resultCollapsed:true}, clips);
    assert.equal(ui.playerPanel.querySelector('iframe'), null);
    assert.equal(ui.element.hidden, true);
    ui.update({...solved, resultCollapsed:false}, clips);
    assert.equal(ui.playerPanel.querySelector('iframe'), null);
    ui.element.querySelector('.primary').click();
    assert.ok(ui.playerPanel.querySelector('iframe'));
    ui.element.querySelector('.secondary').click();
    ui.update({...solved}, clips);
    assert.equal(ui.playerPanel.querySelector('iframe'), null);
    ui.update({...solved, connected:false}, clips);
    ui.update(solved, clips);
    assert.equal(ui.playerPanel.querySelector('iframe'), null);
    ui.element.querySelector('.primary').click();
    assert.ok(ui.playerPanel.querySelector('iframe'));
    ui.update({...state,roundId:2,phase:'COUNTDOWN'}, clips);
    assert.equal(ui.playerPanel.querySelector('iframe'), null);
    ui.update({...state,roundId:2}, clips);
    ui.update({...state,roundId:2,phase:'CLOSED',lastResult:{roundId:2,questionId:'C1Q1'}}, clips);
    assert.equal(ui.playerPanel.querySelector('iframe'), null);
  } finally {
    ui.stop();
    dom.window.close();
  }
});

test('a music winner preserves continuous local loop playback and board return stops it', async () => {
  const dom = new JSDOM('<body></body>', {url:'http://localhost:3000/host/admin'});
  globalThis.document = dom.window.document;
  const { createHostMusicPlayer } = await import('../frontend/components/host-music-player.js');
  const ui = createHostMusicPlayer({autoPlay:false});
  document.body.append(ui.playerPanel, ui.element);
  const clips = { C1Q1: {videoId:'ee2mcqcGL_c', loopHint:{startSeconds:30,endSeconds:50,audioUrl:'/api/host/music/C1Q1/loop'}, hints:[
    {startSeconds:0,endSeconds:2},
    {startSeconds:20,endSeconds:24}, {startSeconds:40,endSeconds:46},
  ]} };
  const state = {role:'host',connected:true,phase:'OPEN',roundId:1,selected:{id:'C1Q1'}};
  const solved = {...state,phase:'CLOSED',lastResult:{roundId:1,questionId:'C1Q1',winnerPlayerId:'P1',winnerTeamId:'T1'}};
  try {
    ui.update(state, clips);
    const audio = ui.playerPanel.querySelector('audio');
    let paused = 0, played = 0;
    audio.play = () => { played++; return Promise.resolve(); };
    audio.pause = () => { paused++; };
    ui.element.querySelector('.primary').click();
    audio.currentTime = 12;
    ui.update(solved, clips);
    assert.equal(paused, 0);
    assert.equal(played, 1);
    assert.equal(audio.loop, true);
    assert.equal(audio.currentTime, 12);
    assert.equal(ui.playerPanel.querySelector('iframe'), null);
    ui.update({...solved}, clips);
    assert.equal(played, 1);
    audio.dispatchEvent(new dom.window.Event('ended'));
    assert.equal(played, 2);
    ui.update({...solved, resultCollapsed:true}, clips);
    assert.equal(paused, 1);
    assert.equal(audio.loop, false);
    assert.equal(audio.currentTime, 0);
    ui.update(solved, clips);
    assert.equal(played, 2);
  } finally {
    ui.stop();
    dom.window.close();
  }
});

test('music automatically cues during countdown and plays once at server reveal', async () => {
  const dom = new JSDOM('<body></body>', {url:'http://localhost:3000/host/admin'});
  globalThis.document = dom.window.document;
  const {createHostMusicPlayer} = await import('../frontend/components/host-music-player.js');
  const playback = [];
  const ui = createHostMusicPlayer({onPlaybackChange:value=>playback.push(value)});
  document.body.append(ui.playerPanel,ui.element);
  const players = [];
  dom.window.YT = {PlayerState:{ENDED:0}, Player:class {
    constructor(frame,options) {this.events=options.events;this.cues=[];this.loads=[];this.plays=0;players.push(this);}
    cueVideoById(segment) {this.cues.push(segment);}
    loadVideoById(segment) {this.loads.push(segment);}
    playVideo() {this.plays++;}
    destroy() {this.destroyed=true;}
  }};
  const clips = {PQ1:{videoId:'-q_S27LbNKU',loopHint:{startSeconds:30,endSeconds:50}}};
  const ready = {role:'host',connected:true,phase:'READY',roundId:0,musicQuestionId:'PQ1'};
  const countdown = {...ready,phase:'COUNTDOWN'};
  const open = {...ready,phase:'OPEN',roundId:1,selected:{id:'PQ1'}};
  try {
    ui.update(ready,clips);
    ui.update(countdown,clips);
    const frame=ui.playerPanel.querySelector('iframe');
    assert(frame && !ui.playerPanel.hidden && ui.playerPanel.classList.contains('is-preparing'));
    assert.equal(new URL(frame.src).searchParams.get('autoplay'),'0');
    await Promise.resolve();
    const player=players[0];
    player.events.onReady({target:player});
    assert.equal(player.cues.length,1);
    assert.equal(player.loads.length,0);
    assert.deepEqual(playback,[]);
    ui.update(open,clips);
    assert.equal(ui.playerPanel.querySelector('iframe'),frame);
    assert(!ui.playerPanel.classList.contains('is-preparing'));
    assert.deepEqual(player.loads,[{videoId:'-q_S27LbNKU',startSeconds:30,endSeconds:50}]);
    assert.deepEqual(playback,[true]);
    ui.update(open,clips);
    assert.equal(player.loads.length,1);
    player.events.onAutoplayBlocked();
    assert.match(ui.element.textContent,/자동 재생이 차단/);
    ui.element.querySelector('.primary').click();
    assert.equal(ui.playerPanel.querySelector('iframe'),frame,'manual retry does not discard the ready player');
    assert.equal(player.loads.length,2);
    player.events.onStateChange({data:0,target:player});
    assert.equal(player.loads.length,3);
    const closed={...open,phase:'CLOSED',lastResult:{roundId:1,questionId:'PQ1',winnerPlayerId:'P1',winnerTeamId:'T1'}};
    ui.update(closed,clips);
    assert.equal(ui.playerPanel.querySelector('iframe'),frame);
    ui.update({...closed,phase:'LOBBY',musicQuestionId:null,selected:null},clips);
    assert(player.destroyed);
    assert.deepEqual(playback,[true,false]);
    ui.update({...countdown,roundId:1},clips);
    await Promise.resolve();
    const late=players[1];
    ui.update({...open,roundId:2},clips);
    late.events.onReady({target:late});
    assert.equal(late.loads.length,1,'late readiness starts only after open');
    ui.element.querySelector('.secondary').click();
    ui.update({...open,roundId:2},clips);
    assert.equal(ui.playerPanel.querySelector('iframe'),null,'manual stop does not auto-restart');
  } finally {ui.stop();dom.window.close();}
});

test('local music is preloaded but silent until reveal', async () => {
  const dom = new JSDOM('<body></body>', {url:'http://localhost:3000/host/admin'});
  globalThis.document = dom.window.document;
  const {createHostMusicPlayer} = await import('../frontend/components/host-music-player.js');
  const ui = createHostMusicPlayer();
  const clips = {PQ1:{videoId:'-q_S27LbNKU',loopHint:{startSeconds:30,endSeconds:50,audioUrl:'/api/host/music/PQ1/loop'}}};
  const state = {role:'host',connected:true,phase:'COUNTDOWN',roundId:0,musicQuestionId:'PQ1'};
  try {
    ui.update(state,clips);
    const audio=ui.playerPanel.querySelector('audio');
    let played=0;
    audio.play=()=>{played++;return Promise.resolve();};
    audio.pause=()=>{};
    assert.equal(audio.preload,'auto');
    assert.equal(ui.playerPanel.querySelector('iframe'),null);
    ui.update(state,clips);
    assert.equal(played,0);
    ui.update({...state,phase:'OPEN',roundId:1,selected:{id:'PQ1'}},clips);
    ui.update({...state,phase:'OPEN',roundId:1,selected:{id:'PQ1'}},clips);
    assert.equal(played,1);
    assert(audio.loop);
  } finally {ui.stop();dom.window.close();}
});

test('host connected player count follows snapshots and connection status', async () => {
  const dom = new JSDOM('<body></body>');
  globalThis.document = dom.window.document;
  const { createConnectedPlayers } = await import('../frontend/components/connected-players.js');
  const { createLiveState, applySnapshot } = await import('../frontend/live-state.js');
  const state = createLiveState('host');
  const badge = createConnectedPlayers();
  document.body.append(badge.element);
  try {
    badge.update(state);
    assert.equal(badge.element.textContent, '현재 접속자 확인 중');
    state.connected = true;
    applySnapshot(state, {
      stateVersion: 1,
      serverTime: Date.now(),
      payload: {
        phase: 'LOBBY', roundId: 0, question: null, usedQuestions: [], scoreboard: [],
        connectedPlayers: 60, remainingAttempts: 3, lastResult: null,
        finalResults: null, chatMode: 'CHAT', countdown: null,
      },
    });
    badge.update(state);
    assert.equal(badge.element.textContent, '현재 접속자 60명');
    state.connected = false;
    badge.update(state);
    assert.equal(badge.element.textContent, '현재 접속자 확인 중');
  } finally {
    dom.window.close();
  }
});

test('host music and background players stay below the quiz board when playback opens', async () => {
  const html = await readFile(new URL('../frontend/index.html', import.meta.url), 'utf8');
  const css = await readFile(new URL('../frontend/styles.css', import.meta.url), 'utf8');
  const dom = new JSDOM(html, {url:'http://localhost:3000/host/admin',pretendToBeVisual:true});
  const practice = {id:'PQ1',categoryId:'PRACTICE',number:1,points:0,prompt:'음악 문제'};
  const catalog = {categories:[],questions:[],practiceQuestions:[practice],bonusQuestions:[],
    musicClips:{PQ1:{videoId:'-q_S27LbNKU',loopHint:{startSeconds:59,endSeconds:79}}}};
  const lobby = {practiceGame:true,phase:'LOBBY',roundId:0,question:null,usedQuestions:[],scoreboard:[],individualScoreboard:[],recentChats:[],chatMode:'CHAT'};
  Object.assign(globalThis,{window:dom.window,document:dom.window.document,location:dom.window.location,
    sessionStorage:dom.window.sessionStorage,requestAnimationFrame:dom.window.requestAnimationFrame.bind(dom.window),
    fetch:async()=>({ok:true,json:async()=>catalog})});
  const style = document.createElement('style');
  style.textContent=css;
  document.head.append(style);
  dom.window.YT={PlayerState:{ENDED:0},Player:class {destroy(){}}};
  class Socket extends EventTarget {
    static OPEN=1;
    static instance;
    readyState=1;
    constructor(){super();Socket.instance=this;queueMicrotask(()=>this.dispatchEvent(new Event('open')));}
    emit(type,requestId,payload,version=1){const event=new Event('message');event.data=JSON.stringify({type,requestId,payload,stateVersion:version,serverTime:Date.now()});this.dispatchEvent(event);}
    send(text){const request=JSON.parse(text);if(request.type==='HOST_AUTH')this.emit('HOST_AUTHENTICATED',request.requestId,{});else if(request.type==='GET_STATE')this.emit('STATE_SNAPSHOT',request.requestId,lobby);}
    close(){}
  }
  globalThis.WebSocket=Socket;
  try {
    await import('../frontend/app.js?host-layout');
    for(let i=0;i<5;i++) await new Promise(resolve=>setImmediate(resolve));
    const workspace=document.querySelector('.workspace');
    const player=document.querySelector('.host-music-player-panel');
    const bgm=document.querySelector('.background-music-panel');
    assert.equal(player.parentElement,workspace.parentElement);
    assert.equal(bgm.parentElement,workspace.parentElement);
    assert(workspace.compareDocumentPosition(player)&dom.window.Node.DOCUMENT_POSITION_FOLLOWING);
    assert(player.compareDocumentPosition(bgm)&dom.window.Node.DOCUMENT_POSITION_FOLLOWING);
    assert(player.hidden);
    Socket.instance.emit('QUESTION_COUNTDOWN',null,{...lobby,phase:'COUNTDOWN',chatMode:'DISABLED',musicQuestionId:'PQ1',countdown:{questionOpensAt:Date.now()+3000}},2);
    assert.equal(dom.window.getComputedStyle(player).position,'absolute');
    const frame=player.querySelector('iframe');
    assert(frame);
    Socket.instance.emit('QUESTION_STARTED',null,{...lobby,phase:'OPEN',roundId:1,chatMode:'ANSWER',question:practice,musicQuestionId:'PQ1',usedQuestions:['PQ1']},3);
    assert(!player.hidden && !player.classList.contains('is-preparing'));
    assert.equal(player.querySelector('iframe'),frame);
    assert.equal(player.parentElement,workspace.parentElement);
    assert(workspace.compareDocumentPosition(player)&dom.window.Node.DOCUMENT_POSITION_FOLLOWING);
    assert.match(player.querySelector('a[href="#quiz-main"]').textContent,/↑/);
  } finally {window.dispatchEvent(new dom.window.Event('pagehide'));dom.window.close();}
});

test('player board popup, countdown lock, CHAT/answer routing and draft clearing', async () => {
  const html = await readFile(new URL('../frontend/index.html', import.meta.url), 'utf8');
  const catalog = JSON.parse(await readFile(new URL('../outputs/questions.json', import.meta.url), 'utf8'));
  catalog.bonusQuestions = catalog.bonusQuestions.map((q, i) => ({ id:q.id, categoryId:'BONUS', number:i+1, points:0 }));
  const dom = new JSDOM(html, { url: 'http://localhost:3000/player', pretendToBeVisual: true });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document,
    location: dom.window.location, sessionStorage: dom.window.sessionStorage,
    requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
    fetch: async () => ({ ok: true, json: async () => catalog }) });
  dom.window.HTMLDialogElement.prototype.showModal = function() { this.setAttribute('open', ''); };
  dom.window.HTMLDialogElement.prototype.close = function() { this.removeAttribute('open'); this.dispatchEvent(new dom.window.Event('close')); };
  let measuredBoardHeight = 684;
  document.querySelector('.board').getBoundingClientRect = () => ({ height: measuredBoardHeight });
  let current = { phase: 'READY', roundId: 0, question: null, usedQuestions: [],
    scoreboard: ['A301','A302','A303','A305','A306','A307','A308','F103','F104','팀 없는 사람'].map((teamName, i) => ({teamId:`T${i+1}`, teamName, score:0, rank:1})), remainingAttempts: 3,
    me: null, lastResult: null, chatMode: 'CHAT', recentChats: [], countdown: null };
  let version = 1;
  const requests = [];
  class Socket extends EventTarget {
    static OPEN = 1;
    static instance;
    readyState = 1;
    constructor() { super(); Socket.instance = this; queueMicrotask(() => this.dispatchEvent(new Event('open'))); }
    emit(type, requestId, payload) {
      const event = new Event('message');
      event.data = JSON.stringify({ type, requestId, eventId: version, stateVersion: version, serverTime: Date.now(), payload });
      this.dispatchEvent(event);
    }
    snapshot() { this.emit('STATE_SNAPSHOT', null, current); }
    send(text) {
      const request = JSON.parse(text); requests.push(request);
      if (request.type === 'GET_STATE') this.emit('STATE_SNAPSHOT', request.requestId, current);
      if (request.type === 'GET_CHAT_HISTORY') {
        const playerId = request.payload.playerId;
        this.emit('CHAT_HISTORY', request.requestId, { playerId, messages: [
          { messageId:'old-message', playerId, nickname:'다른 참가자', message:'오래된 메시지', serverTime:Date.now()-1000 },
          ...current.recentChats.filter(message => message.playerId === playerId),
        ] });
      }
      if (request.type === 'JOIN') {
        current.me = { playerId: 'p1', nickname: request.payload.nickname, teamId: request.payload.teamId };
        current.individualScoreboard = [{...current.me, score:0, rank:1}, {playerId:'p2',nickname:'동료',teamId:'T1',score:0,rank:1}];
        this.emit('JOINED', request.requestId, { ...current.me, token: 'test-token' }); this.snapshot();
      }
      if (request.type === 'CHAT') {
        this.emit('CHAT_RESULT', request.requestId, { accepted: true, code: 'CHAT_ACCEPTED' });
        current.recentChats = [{ messageId: 'm1', playerId: 'p1', nickname: '테스트', message: request.payload.message }];
        this.snapshot();
      }
      if (request.type === 'REACT') {
        const {messageId,kind} = request.payload;
        this.emit('REACTION_UPDATED',request.requestId,{messageId,counts:{[kind]:1},mine:kind});
      }
      if (request.type === 'SUBMIT_ANSWER') {
        const message = { messageId: 'answer-message', playerId: 'p1', nickname: '테스트', message: request.payload.answer };
        current.recentChats.push(message);
        this.emit('CHAT_MESSAGE', null, message);
        this.emit('ANSWER_RECEIVED', request.requestId, { accepted: true });
        this.emit('ANSWER_RESULT', request.requestId, { code: 'WRONG_ANSWER' });
      }
    }
    close() {}
  }
  globalThis.WebSocket = Socket;
  const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve)); };
  const submit = () => document.querySelector('.answer-form').dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
  try {
    await import('../frontend/app.js');
    await settle();
    const uiToggle = document.querySelector('.ui-visibility-toggle');
    assert.equal(uiToggle.previousElementSibling.className,'background-switcher');
    const requestsBeforeToggle = requests.length;
    uiToggle.click();
    assert(document.documentElement.hasAttribute('data-ui-hidden'));
    document.querySelector('.background-arrow').click();
    assert.equal(document.documentElement.dataset.background,'7');
    uiToggle.click();
    assert(!document.documentElement.hasAttribute('data-ui-hidden'));
    assert.equal(requests.length,requestsBeforeToggle);
    document.querySelector('#nickname').value = '테스트';
    assert.deepEqual(Array.from(document.querySelectorAll('#team option')).slice(1).map(option=>option.textContent), ['A301','A302','A303','A305','A306','A307','A308','F103','F104','팀 없는 사람']);
    document.querySelector('#team').value = 'T10';
    document.querySelector('.join-form').dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
    const joinDialog = document.querySelector('.team-join-dialog');
    assert(joinDialog.open);
    assert.match(joinDialog.textContent,/팀 없는 사람/);
    assert.match(joinDialog.textContent,/팀을 변경할 수 없습니다/);
    assert.equal(requests.filter(request=>request.type === 'JOIN').length,0);
    joinDialog.querySelector('.team-join-cancel').click();
    assert(!joinDialog.open);
    assert.equal(requests.filter(request=>request.type === 'JOIN').length,0);
    document.querySelector('#team').value = 'T1';
    document.querySelector('.join-form').dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
    assert(joinDialog.open);
    joinDialog.querySelector('.team-join-confirm').click();
    await settle();
    assert(!joinDialog.open);
    assert.equal(document.querySelector('.chat-panel h2').textContent, '일반 채팅');
    assert.equal(document.activeElement, document.querySelector('#answer'));
    const scoreboard = document.querySelector('#team-scoreboard');
    const scoreboardButton = document.querySelector('.scoreboard-button');
    assert.equal(scoreboardButton.textContent, '팀·개인 점수판');
    assert(document.querySelector('.board .board-scoreboard-slot').contains(scoreboardButton));
    assert.equal(document.querySelector('.page-actions .scoreboard-button'), null);
    assert.equal(document.querySelector('.workspace').style.getPropertyValue('--board-height'), '684px');
    measuredBoardHeight = 820;
    window.dispatchEvent(new dom.window.Event('resize'));
    assert.equal(document.querySelector('.workspace').style.getPropertyValue('--board-height'), '820px');
    assert(document.querySelector('.chat-panel .player-profile'));
    assert(!scoreboard.open);
    scoreboardButton.click();
    assert(scoreboard.open);
    assert.equal(scoreboard.querySelectorAll('tbody tr').length, 10);
    assert.equal(scoreboard.querySelector('.my-team th').textContent, 'A301내 팀');
    current.scoreboard[0] = { ...current.scoreboard[0], score:100 };
    current.individualScoreboard[0] = {...current.individualScoreboard[0], score:100};
    current.individualScoreboard[1] = {...current.individualScoreboard[1], rank:2};
    version++; Socket.instance.snapshot();
    assert(scoreboard.open);
    assert.equal(scoreboard.querySelector('.my-team .team-score').textContent, '100점');
    scoreboard.querySelector('[data-mode="individual"]').click();
    assert.equal(scoreboard.querySelectorAll('tbody tr').length, 2);
    assert.equal(scoreboard.querySelector('.my-team th').textContent, '테스트 (A301)나');
    assert.equal(scoreboard.querySelector('.my-team .team-score').textContent, '100점');
    assert(document.querySelector('.player-profile').textContent.includes('개인 점수 100 · 1위'));
    current.individualScoreboard[0] = {...current.individualScoreboard[0], score:200};
    version++; Socket.instance.snapshot();
    assert.equal(scoreboard.querySelector('.my-team .team-score').textContent, '200점');
    scoreboard.querySelector('[data-mode="team"]').click();
    scoreboard.querySelector('.scoreboard-close').click();
    assert(!scoreboard.open);
    assert.equal(document.activeElement, scoreboardButton);
    document.querySelector('#answer').value = '<img src=x onerror=alert(1)>';
    submit(); await settle();
    assert.equal(requests.at(-1).type, 'CHAT');
    assert.equal(document.querySelector('.public-message p').textContent, '<img src=x onerror=alert(1)>');
    assert.equal(document.querySelector('.public-message p img'), null);
    assert(document.querySelector('.public-message').classList.contains('message-outgoing'));
    document.querySelector('.public-message .reaction-button[data-kind="SKULL"]').click();
    await settle();
    assert.equal(requests.at(-1).type,'REACT');
    assert.equal(requests.at(-1).payload.messageId,'m1');
    assert.equal(document.querySelector('.public-message .reaction-button[data-kind="SKULL"]').getAttribute('aria-pressed'),'true');
    assert.equal(document.querySelectorAll('.public-message').length,1);
    Socket.instance.emit('CHAT_RESULT', null, { accepted: false, code: 'CONTENT_BLOCKED' });
    assert(document.querySelector('.notice').textContent.includes('비속어 또는 부적절한 표현'));
    assert.equal(document.querySelectorAll('.public-message').length, 1);
    Socket.instance.emit('ERROR',null,{code:'CHAT_COOLDOWN',remainingMillis:20000});
    assert(document.querySelector('.send').disabled);
    assert(document.querySelector('.answer-form p').textContent.includes('20초 후'));
    current.chatCooldownMs=0;
    version++; Socket.instance.snapshot();
    assert(!document.querySelector('.send').disabled);
    document.querySelector('#answer').value = '이 초안은 정답으로 보내지면 안 됨';
    current = { ...current, phase: 'COUNTDOWN', chatMode: 'DISABLED', countdown: { countdownId: 'c1', questionOpensAt: Date.now() + 3000 } };
    version++;
    Socket.instance.snapshot();
    assert.equal(document.querySelector('.countdown-number').textContent, '3');
    assert(!document.querySelector('#answer').disabled);
    assert(document.querySelector('.send').disabled);
    assert.equal(document.activeElement, document.querySelector('#answer'));
    assert.equal(document.querySelector('#answer').value, '');
    document.querySelector('#answer').value = '미리 입력한 답안';
    const count = requests.length;
    submit(); await settle();
    assert.equal(requests.length, count);
    assert.equal(document.querySelector('#answer').value, '미리 입력한 답안');
    current = { ...current, phase: 'OPEN', chatMode: 'ANSWER', countdown: null, roundId: 1,
      question: { id: 'C1Q1', categoryId: 'C1', number: 1, points: 100, prompt: '1번', imageUrl:'/api/question-image/C1Q1' }, usedQuestions: ['C1Q1'] };
    version++; Socket.instance.snapshot();
    assert.equal(document.querySelector('.board .question-preview .prompt').textContent, '1번');
    assert.equal(document.querySelector('.board .question-image').getAttribute('src'), '/api/question-image/C1Q1');
    assert.equal(document.querySelector('.detail-column .question-preview'), null);
    assert(!document.querySelector('#answer').disabled);
    assert.equal(document.activeElement, document.querySelector('#answer'));
    assert.equal(document.querySelector('#answer').maxLength, 100);
    assert.equal(document.querySelector('#answer').value, '미리 입력한 답안');
    assert(!document.querySelector('.send').disabled);
    const stableAnswer = document.querySelector('#answer');
    stableAnswer.value = '한글';
    stableAnswer.dispatchEvent(new dom.window.Event('compositionstart'));
    version++; Socket.instance.snapshot();
    assert.equal(document.querySelector('#answer'), stableAnswer);
    assert.equal(document.activeElement, stableAnswer);
    assert.equal(stableAnswer.value, '한글');
    const beforeCompositionSubmit = requests.length;
    submit(); await settle();
    assert.equal(requests.length, beforeCompositionSubmit);
    stableAnswer.dispatchEvent(new dom.window.Event('compositionend'));
    Socket.instance.emit('ANSWER_RESULT', null, { code: 'CONTENT_BLOCKED' });
    assert(document.querySelector('.notice').textContent.includes('전송되지 않았습니다'));
    document.querySelector('#answer').value = 'wrong'; submit(); await settle();
    assert.equal(requests.at(-1).type, 'SUBMIT_ANSWER');
    assert.equal(requests.at(-1).roundId, 1);
    assert.equal(document.querySelector('.public-message .chat-author').textContent, '테스트');
    assert.equal(document.querySelector('.public-message').dataset.rank, '1');
    assert.equal(document.querySelector('.public-message .chat-rank-badge').textContent, '👑 1위');
    assert.equal(document.querySelectorAll('.public-message p')[1].textContent, 'wrong');
    assert(!document.querySelector('.messages').textContent.includes('오답'));
    assert(!document.querySelector('.messages').textContent.includes('접수'));
    assert(!document.querySelector('.messages').textContent.includes('나의 답안'));
    assert(!document.querySelector('.notice'));
    current.remainingAttempts = 0;
    version++; Socket.instance.snapshot();
    assert(!document.querySelector('.send').disabled, 'legacy remaining count does not block submission');
    const incoming = {messageId:'other-message', playerId:'p2', nickname:'다른 참가자', teamId:'T2', message:'받은 메시지'};
    current.recentChats.push(incoming);
    Socket.instance.emit('CHAT_MESSAGE', null, incoming);
    assert.equal(document.querySelector('.message-incoming p').textContent, '받은 메시지');
    assert.equal(document.querySelector('.message-incoming small').textContent, '다른 참가자');
    assert.equal(document.querySelector('.message-incoming').dataset.team, 'T2');
    assert.equal(document.querySelector('.message-incoming .chat-rank-badge'), null, 'zero points have no medal');
    current.individualScoreboard = [
      {...current.individualScoreboard[1], nickname:'다른 참가자', teamId:'T2', score:300, rank:1},
      {...current.individualScoreboard[0], score:200, rank:2},
    ];
    version++; Socket.instance.snapshot();
    assert.equal(document.querySelector('.message-incoming').dataset.rank, '1');
    assert.equal(document.querySelector('.message-incoming').dataset.team, 'T2');
    assert.equal(document.querySelector('.message-outgoing').dataset.rank, '2');
    assert.equal(document.querySelector('.message-outgoing .chat-rank-badge').textContent, '🥈 2위');
    const celebration = document.querySelector('.chat-leader-celebration');
    assert(!celebration.hidden);
    assert(celebration.textContent.includes('다른 참가자님이 개인 1위'));
    const celebrationContent = celebration.firstElementChild;
    Socket.instance.snapshot();
    assert.equal(celebration.firstElementChild, celebrationContent, 'same leader does not replay the celebration');
    document.querySelector('.message-incoming .chat-author').click();
    await settle();
    const historyDialog = document.querySelector('.chat-history-dialog');
    assert(historyDialog.open);
    assert.equal(requests.at(-1).type, 'GET_CHAT_HISTORY');
    assert.equal(requests.at(-1).payload.playerId, 'p2');
    assert.equal(historyDialog.querySelector('h2').textContent, '다른 참가자님의 채팅 내역');
    assert.equal(historyDialog.dataset.rank, '1');
    assert.equal(historyDialog.querySelector('.chat-rank-badge').textContent, '👑 1위');
    assert.equal(historyDialog.querySelectorAll('.chat-history-row').length, 2);
    assert(historyDialog.textContent.includes('오래된 메시지'));
    Socket.instance.emit('CHAT_MESSAGE', null, incoming);
    assert.equal(historyDialog.querySelectorAll('.chat-history-row').length, 2);
    Socket.instance.emit('CHAT_MESSAGE', null, { ...incoming, messageId:'new-message', message:'새 메시지' });
    assert.equal(historyDialog.querySelectorAll('.chat-history-row').length, 3);
    assert(historyDialog.open);
    historyDialog.querySelector('button').click();
    assert(!historyDialog.open);
    Socket.instance.emit('SHARED_CHAT_HISTORY', null, { playerId:'p2', nickname:'다른 참가자', teamId:'T2', messages:[incoming] });
    // Sharing cannot obscure a live question.
    assert(!document.querySelector('.shared-chat-overlay'));
    Socket.instance.emit('SHARED_CHAT_HISTORY', null, {});
    document.querySelector('#answer').value = '이 답안은 일반 채팅으로 보내지면 안 됨';
    current = { ...current, phase: 'CLOSED', chatMode: 'CHAT', question: { ...current.question, acceptedAnswers: ['1'] },
      lastResult: { roundId:1, questionId:'C1Q1', winnerPlayerId:'p1', winnerTeamId:'T1', points: 100 },
      questionWinners: [{questionId:'C1Q1', playerId:'p1', nickname:'테스트', teamId:'T1'}] };
    version++; Socket.instance.snapshot();
    assert.equal(document.querySelector('#answer').value, '');
    assert.equal(document.querySelector('.chat-panel h2').textContent, '일반 채팅');
    assert(document.querySelector('.board .answer-preview').textContent.includes('1'));
    const answerCelebration = document.querySelector('.answer-celebration');
    assert(!answerCelebration.hidden);
    assert.equal(answerCelebration.dataset.team, 'T1');
    assert.equal(answerCelebration.querySelectorAll('.answer-confetti').length, 24);
    assert.equal(document.querySelector('.round-winner-title').textContent, '내가 정답!');
    assert.equal(document.querySelector('.round-winner-name').textContent, '테스트');
    assert(document.querySelector('.question-grid').hasAttribute('inert'));
    assert(!document.querySelector('.next-question-note'));
    assert(document.querySelector('.winner-result-overlay'));
    assert.deepEqual([...document.querySelectorAll('.round-winner-score')].map(row=>row.textContent), ['팀+100점', '개인+100점']);
    const winnerPanel = document.querySelector('.winner-history-panel');
    assert(winnerPanel.textContent.includes('불러오는 중'));
    const winnerHistory = {roundId:1,questionId:'C1Q1',playerId:'p1',correctMessageId:'correct-1',messages:[
      {messageId:'old-1',playerId:'p1',message:'이전 오답',serverTime:Date.now()-2000},
      {messageId:'correct-1',playerId:'p1',message:'1',serverTime:Date.now()},
    ]};
    Socket.instance.emit('ROUND_WINNER_HISTORY',null,winnerHistory);
    assert.equal(document.querySelector('.winner-history-panel'), winnerPanel);
    assert.equal(winnerPanel.querySelectorAll('.chat-history-row').length,2);
    assert.equal(winnerPanel.querySelector('.winner-correct-message p').textContent,'1');
    assert.equal(winnerPanel.querySelector('.winner-answer-label').textContent,'✓ 정답');
    Socket.instance.emit('REACTION_UPDATED',null,{messageId:'correct-1',counts:{HEART:3},mine:null});
    assert.equal(winnerPanel.querySelector('.winner-correct-message .reaction-button[data-kind="HEART"] .reaction-count').textContent,'3');
    const winnerList = winnerPanel.querySelector('.winner-history-messages');
    Object.defineProperties(winnerList, {scrollHeight:{value:500}, clientHeight:{value:150}});
    winnerList.scrollTop = 17;
    const afterWin = {messageId:'after-win',playerId:'p1',nickname:'테스트',teamId:'T1',message:'정답 후 채팅'};
    Socket.instance.emit('CHAT_MESSAGE',null,{...incoming,messageId:'after-other'});
    assert.equal(winnerList.scrollTop,17,'other room messages do not reset history scroll');
    assert.equal(winnerPanel.querySelectorAll('.chat-history-row').length,2,'other player messages do not enter winner history');
    Socket.instance.emit('CHAT_MESSAGE',null,afterWin);
    assert.equal(winnerList.scrollTop,17,'reading older messages preserves scroll');
    assert.equal(winnerPanel.querySelectorAll('.chat-history-row').length,3);
    assert(winnerPanel.textContent.includes('정답 후 채팅'));
    Socket.instance.emit('CHAT_MESSAGE',null,afterWin);
    Socket.instance.emit('ROUND_WINNER_HISTORY',null,winnerHistory);
    assert.equal(winnerPanel.querySelectorAll('.chat-history-row').length,3,'duplicate and older events never erase live chat');
    Socket.instance.emit('ROUND_WINNER_HISTORY',null,{...winnerHistory,roundId:99});
    assert.equal(winnerPanel.querySelector('.winner-correct-message p').textContent,'1');
    const firstConfetti = answerCelebration.firstElementChild;
    Socket.instance.snapshot();
    assert.equal(answerCelebration.firstElementChild, firstConfetti, 'duplicate snapshots do not restart the burst');
    document.querySelector('.board .question-preview .secondary').click();
    assert.equal(document.querySelector('.board-overlay'), null);
    assert(!document.querySelector('.question-grid').hasAttribute('inert'));
    assert(answerCelebration.hidden, 'collapse dismisses the current burst');
    Socket.instance.emit('SHARED_CHAT_HISTORY', null, { playerId:'p2', nickname:'다른 참가자', teamId:'T2', messages:[incoming] });
    const sharedBoard = document.querySelector('.shared-chat-overlay');
    assert(sharedBoard);
    assert.equal(sharedBoard.dataset.team, 'T2');
    assert.equal(sharedBoard.dataset.rank, '1');
    assert.equal(sharedBoard.querySelector('h2').textContent, '다른 참가자님의 이야기');
    assert.equal(sharedBoard.querySelectorAll('.chat-history-row').length, 1);
    assert.equal(sharedBoard.querySelector('.shared-chat-close'), null);
    Socket.instance.emit('CHAT_MESSAGE', null, { ...incoming, messageId:'shared-live', message:'정답 소감' });
    assert.equal(document.querySelector('.shared-chat-overlay'), sharedBoard);
    assert(sharedBoard.textContent.includes('정답 소감'));
    assert.equal(sharedBoard.querySelectorAll('.chat-history-row').length, 2);
    Socket.instance.emit('SHARED_CHAT_HISTORY', null, {});
    assert(!document.querySelector('.shared-chat-overlay'));
    const wonTile = document.querySelector('[data-question-id="C1Q1"]');
    assert(wonTile.classList.contains('has-winner'));
    assert.equal(wonTile.dataset.team, 'T1');
    assert(!wonTile.disabled);
    wonTile.click();
    await settle();
    assert(historyDialog.open);
    assert.equal(historyDialog.dataset.team, 'T1');
    assert.equal(historyDialog.dataset.rank, '2');
    assert.equal(historyDialog.querySelector('h2').textContent, '테스트님의 채팅 내역');
    assert.equal(requests.at(-1).payload.playerId, 'p1');
    historyDialog.querySelector('button').click();
    assert(!historyDialog.open);
    document.querySelector('.recent-result-button').click();
    assert(document.querySelector('.board-overlay'));
    assert.equal(document.querySelector('.winner-correct-message p').textContent,'1');
    assert(document.querySelector('.winner-history-panel').textContent.includes('정답 후 채팅'));
    assert(answerCelebration.hidden, 'reopening an existing result does not replay the burst');
    current = { ...current, phase: 'FINISHED', chatMode: 'READ_ONLY' };
    version++; Socket.instance.snapshot();
    assert(document.querySelector('#answer').disabled);
    scoreboardButton.click();
    assert.equal(scoreboard.querySelector('h2').textContent, '최종 팀 순위');
    scoreboard.dispatchEvent(new dom.window.Event('click', {bubbles:true}));
    assert(!scoreboard.open);
    const podium = [{teamId:'T1',teamName:'A301',score:300,rank:1},
      {teamId:'T2',teamName:'A302',score:200,rank:2}, {teamId:'T3',teamName:'A303',score:100,rank:3}];
    const individualPodium = [{playerId:'p1',nickname:'테스트',teamId:'T1',score:200,rank:1}];
    uiToggle.click();
    current = { ...current, finalResults: { confirmationId:'confirmed-1', confirmedAt:Date.now(), podium, individualPodium } };
    version++; Socket.instance.emit('RESULTS_CONFIRMED', null, current);
    const announcement = document.querySelector('.final-results-dialog');
    assert(!announcement.open, 'background-only mode suppresses automatic modal presentation');
    uiToggle.click();
    assert(announcement.open);
    assert.equal(announcement.querySelectorAll('.team-podium .podium-team').length, 3);
    assert.equal(announcement.querySelector('.individual-podium .podium-team strong').textContent, '테스트 (A301)나');
    assert.equal(announcement.querySelector('.podium-rank-1 strong').textContent, 'A301내 팀');
    announcement.querySelector('.scoreboard-close').click();
    assert(!announcement.open);
    Socket.instance.snapshot();
    assert(!announcement.open, 'repeated snapshot must not reopen dismissed results');
    const viewResult = [...document.querySelectorAll('.page-actions button')].find(button => button.textContent === '확정 결과 보기');
    viewResult.click();
    assert(announcement.open);
    assert(announcement.querySelector('.bonus-start').hidden, 'participant cannot start bonus');
    current = {...current, bonusGame:true, phase:'LOBBY', chatMode:'CHAT', question:null};
    version++; Socket.instance.emit('BONUS_GAME_STARTED', null, current);
    assert(!announcement.open);
    assert.equal(document.querySelector('.board h1').textContent, '보너스 문제판');
    assert.equal(document.querySelectorAll('.question-tile').length, 1);
    assert.equal(document.querySelector('.question-tile').dataset.questionId, 'BQ1');
    assert.equal(document.querySelector('.board-count').textContent, '1개 남음');
    assert(!document.querySelector('#answer').disabled);
    assert.equal(document.querySelector('.message-outgoing').dataset.rank, '1', 'use frozen podium in bonus game');
    assert.equal(document.querySelector('.message-incoming').dataset.rank, undefined);
    assert(celebration.hidden);
  } finally {
    window.dispatchEvent(new dom.window.Event('pagehide'));
    dom.window.close();
  }
});

test('winner history restores from an explicit snapshot and clears for a different round', async () => {
  const {createLiveState, applySnapshot, applyWinnerHistory} = await import('../frontend/live-state.js');
  const state = createLiveState('host');
  const history = {roundId:1,questionId:'C1Q1',playerId:'p1',correctMessageId:'m1',messages:[{messageId:'m1',message:'정답'}]};
  const payload = {phase:'CLOSED', roundId:1, question:{id:'C1Q1'}, usedQuestions:['C1Q1'], lastResult:{roundId:1,winnerPlayerId:'p1'}, winnerHistory:history};
  applySnapshot(state,{stateVersion:1,payload});
  assert.equal(state.winnerHistory,history);
  applySnapshot(state,{stateVersion:2,payload:{...payload,winnerHistory:undefined}});
  assert.equal(state.winnerHistory,history);
  applySnapshot(state,{stateVersion:3,payload:{...payload,phase:'OPEN',roundId:2,question:{id:'C1Q2'},winnerHistory:undefined}});
  assert.equal(state.winnerHistory,null);
  applyWinnerHistory(state,history);
  assert.equal(state.winnerHistory,null);
});

test('open photo questions use the expanded board overlay for hosts and players', async () => {
  const dom = new JSDOM('<body></body>');
  globalThis.document = dom.window.document;
  const { renderBoardOverlay } = await import('../frontend/components/board-overlay.js');
  const board = document.createElement('section');
  const catalog = {categories:[{id:'C2', name:'Photos'}]};
  const selected = {id:'C2Q1', categoryId:'C2', number:1, points:100, prompt:'Guess the photo'};
  try {
    for (const role of ['host', 'player']) {
      for (const images of [{imageUrl:'/photo.jpg'}, {imageUrls:['/one.jpg', '/two.jpg']}]) {
        const state = {role, phase:'OPEN', selected:{...selected, ...images}};
        renderBoardOverlay(board, {state, catalog});
        assert(board.querySelector('.photo-question-overlay .question-preview img'));
        renderBoardOverlay(board, {state:{...state, phase:'CLOSED'}, catalog});
        assert(!board.querySelector('.photo-question-overlay'));
      }
      renderBoardOverlay(board, {state:{role, phase:'OPEN', selected}, catalog});
      assert(board.querySelector('.question-overlay'));
      assert(!board.querySelector('.photo-question-overlay'));
    }
  } finally {dom.window.close();}
});

test('network questions separate context and question for hosts and players', async () => {
  const production = JSON.parse(await readFile(new URL('../outputs/questions.json', import.meta.url), 'utf8'));
  const dom = new JSDOM('<body></body>');
  globalThis.document = dom.window.document;
  const { renderBoardOverlay } = await import('../frontend/components/board-overlay.js');
  const board = document.createElement('section');
  const catalog = {categories:production.categories};
  const networkQuestions = production.questions.filter(q=>q.categoryId==='C5');
  try {
    assert.equal(networkQuestions.length,5);
    assert.deepEqual(networkQuestions.map(q=>q.acceptedAnswers[0]), ['DNS','이더넷','소켓','운영체제','캡슐화']);
    for (const role of ['host','player']) {
      for (const q of networkQuestions) {
        const {acceptedAnswers, ...selected} = q;
        for (const phase of ['OPEN','CLOSED']) {
          renderBoardOverlay(board, {state:{role, phase, selected}, catalog});
          const prompt = board.querySelector('.network-question .prompt');
          assert.equal(prompt.textContent, q.prompt);
          assert.equal(prompt.querySelector('.network-question-ask').textContent, q.prompt.split('\n').at(-1));
          assert(prompt.querySelector('.network-question-context'));
        }
      }
      renderBoardOverlay(board, {state:{role, phase:'OPEN', selected:production.questions[0]}, catalog});
      assert(!board.querySelector('.network-question'));
    }
  } finally {dom.window.close();}
});

test('music question photos appear only after a correct answer, with playback controls maintained', async () => {
  const production = JSON.parse(await readFile(new URL('../outputs/questions.json', import.meta.url), 'utf8'));
  const dom = new JSDOM('<body></body>');
  globalThis.document = dom.window.document;
  const {renderBoardOverlay} = await import('../frontend/components/board-overlay.js');
  const board = document.createElement('section');
  const musicControls = document.createElement('section');
  musicControls.className='host-music-panel';
  const catalog = {categories:[...production.categories,{id:'PRACTICE',name:'연습 문제'}]};
  try {
    for (const question of [...production.questions.filter(q=>q.categoryId==='C1'),{...production.practiceQuestion,categoryId:'PRACTICE',number:1,points:0}]) {
      assert(question.imageFile);
      const {acceptedAnswers,imageFile,musicClip,...selected}=question;
      const imageUrl=`/api/question-image/${question.id}`;
      for (const role of ['host','player']) {
        const state={role,phase:'COUNTDOWN',roundId:1,selected,countdownDeadline:performance.now()+3000};
        renderBoardOverlay(board,{state,catalog,musicControls});
        assert(!board.querySelector('img'));
        renderBoardOverlay(board,{state:{...state,phase:'OPEN'},catalog,musicControls});
        assert(!board.querySelector('img'));
        assert.equal(Boolean(board.querySelector('.host-music-panel')),role==='host');
        assert(!board.querySelector('.answer-preview'));
        renderBoardOverlay(board,{state:{...state,phase:'CLOSED',lastResult:{roundId:1,questionId:question.id,points:0}},catalog,musicControls});
        assert(!board.querySelector('img'),'no winner means no image');
        renderBoardOverlay(board,{state:{...state,phase:'CLOSED',practiceGame:question.categoryId==='PRACTICE',selected:{...selected,imageUrl,acceptedAnswers},lastResult:{roundId:1,questionId:question.id,winnerPlayerId:'p1',winnerTeamId:'T1',points:question.points}},catalog,musicControls});
        const image=board.querySelector('.winner-result-overlay .question-image');
        assert.equal(image.getAttribute('src'),imageUrl);
        assert.equal(Boolean(board.querySelector('.host-music-panel')),role==='host');
      }
    }
  } finally {dom.window.close();}
});

test('second movie hint is host-triggered and both images appear once revealed', async () => {
  const dom = new JSDOM('<body></body>');
  globalThis.document = dom.window.document;
  const { renderBoardOverlay } = await import('../frontend/components/board-overlay.js');
  const board = document.createElement('section');
  const catalog = {categories:[{id:'C4',name:'영화'}]};
  const selected = {id:'C4Q5',categoryId:'C4',number:5,points:500,prompt:'영화 제목은?',imageUrl:'/first.jpg',hasAdditionalImage:true};
  let revealed = 0;
  const state = {role:'host',connected:true,phase:'OPEN',selected};
  const render = (state) => renderBoardOverlay(board,{state,catalog,onRevealHint:()=>revealed++});
  try {
    render(state);
    assert.equal(board.querySelectorAll('img').length, 1);
    board.querySelector('.reveal-image-hint').click();
    assert.equal(revealed, 1);
    render({...state, role:'player'});
    assert.equal(board.querySelector('.reveal-image-hint'), null);
    assert.equal(board.querySelectorAll('img').length, 1);
    for (const role of ['host','player']) {
      render({...state,role,selected:{...selected,additionalImageUrl:'/second.png'}});
      assert.equal(board.querySelector('.reveal-image-hint'), null);
      assert.deepEqual([...board.querySelectorAll('.question-gallery--two img')].map(img=>img.getAttribute('src')), ['/first.jpg','/second.png']);
    }
  } finally {dom.window.close();}
});

test('bonus gallery displays all five photos without revealing names', async () => {
  const dom = new JSDOM('<body></body>');
  globalThis.document = dom.window.document;
  const { createQuestionCard } = await import('../frontend/components/question-card.js');
  const imageUrls = Array.from({length:5}, (_, i) => `/api/question-image/BQ1/${i}`);
  const catalog = {categories:[{id:'BONUS', name:'보너스 게임'}]};
  const state = {bonusGame:true, phase:'OPEN', selected:{id:'BQ1', categoryId:'BONUS', number:1, prompt:'다섯 분의 성함은?', imageUrls}};
  try {
    const card = createQuestionCard({state,catalog});
    assert(card.classList.contains('has-question-gallery'));
    const images = [...card.querySelectorAll('.question-gallery-image')];
    assert.deepEqual(images.map(img => img.getAttribute('src')), imageUrls);
    assert.deepEqual(images.map(img => img.alt), imageUrls.map((_, i) => `문제 사진 ${i+1}`));
    assert(!card.querySelector('.answer-preview'));
    assert(!createQuestionCard({state:{...state,phase:'COUNTDOWN'},catalog}).querySelector('.question-gallery'));
  } finally {dom.window.close();}
});

test('answer celebrations distinguish winner, teammate, manual close and bonus without replay', async () => {
  const dom = new JSDOM('<body></body>', {pretendToBeVisual:true});
  globalThis.document = dom.window.document;
  const { createAnswerCelebration, roundWinner } = await import('../frontend/lib/answer-celebration.js');
  const { createQuestionCard } = await import('../frontend/components/question-card.js');
  const ui = createAnswerCelebration({duration:20});
  const selected = {id:'C1Q1', categoryId:'C1', number:1, points:100, prompt:'문제', acceptedAnswers:['답']};
  const catalog = {categories:[{id:'C1',name:'상식'}]};
  const state = {connected:true, phase:'CLOSED', roundId:1, selected, playerId:'p2', teamId:'T1', questionWinners:new Map([['C1Q1',{playerId:'p1',nickname:'정답자', teamId:'T1'}]]), lastResult:{roundId:1,questionId:'C1Q1', winnerPlayerId:'p1',winnerTeamId:'T1',points:100}};
  try {
    ui.update(state);
    assert(ui.element.hidden, 'initial closed snapshot is not a new celebration');
    assert.equal(createQuestionCard({state,catalog}).querySelector('.round-winner-title').textContent, '우리 팀 정답!');
    assert.equal(createQuestionCard({state:{...state,teamId:'T2'},catalog}).querySelector('.round-winner-title').textContent, '정답자 등장!');
    ui.update({...state,phase:'OPEN'});
    ui.update(state);
    assert(!ui.element.hidden);
    await new Promise(resolve=>setTimeout(resolve,30));
    assert(ui.element.hidden);
    ui.update(state);
    assert(ui.element.hidden, 'repeated snapshot after timeout is not replayed');
    ui.update({...state,phase:'OPEN',roundId:2});
    const manual = {...state,roundId:2,lastResult:{roundId:2,questionId:'C1Q1',winnerPlayerId:null,winnerTeamId:null,points:0}};
    ui.update(manual);
    assert(ui.element.hidden);
    assert(!createQuestionCard({state:manual,catalog}).querySelector('.round-winner'));
    assert.equal(roundWinner({...state,roundId:3}),null, 'previous round winner must not leak');
    const bonus = {...state,bonusGame:true,roundId:3,lastResult:{...state.lastResult,roundId:3,points:0}};
    ui.update({...bonus,phase:'OPEN'});
    ui.update(bonus);
    assert(!ui.element.hidden);
    const bonusCard = createQuestionCard({state:bonus,catalog});
    assert(bonusCard.querySelector('.round-winner-bonus'));
    assert(!bonusCard.querySelector('.round-winner-scores'));
    ui.reset();
    ui.update(bonus);
    assert(ui.element.hidden, 'reconnect to closed round does not replay');
  } finally {ui.reset(); dom.window.close();}
});

test('ranked chat supports bronze, ties, demotion, zero-score exclusion and reconnect baseline', async () => {
  const dom = new JSDOM('<body></body>', {pretendToBeVisual:true});
  globalThis.document = dom.window.document;
  globalThis.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
  const { createChatPanel } = await import('../frontend/components/chat-panel.js');
  const { chatRanks, createLeaderCelebration } = await import('../frontend/lib/chat-ranks.js');
  const player = (id, score, rank) => ({playerId:id, nickname:id, score, rank});
  const state = {connected:true, phase:'CLOSED', individualScoreboard:[player('a', 500, 1), player('b', 500, 1), player('c', 100, 3), player('d', 0, 4)]};
  const props = {enabled:false, mode:'CHAT', recentChats:state.individualScoreboard.map(p => ({...p, teamId:'T1', message:'hello'}))};
  const celebration = createLeaderCelebration({duration:20});
  try {
    const panel = createChatPanel({...props, ranks:chatRanks(state)});
    document.body.append(panel);
    assert.deepEqual([...panel.querySelectorAll('.message')].map(row=>row.dataset.rank), ['1','1','3',undefined]);
    assert.equal(panel.querySelector('[data-rank="3"] .chat-rank-badge').textContent, '🥉 3위');
    celebration.update(state);
    assert(celebration.element.hidden, 'initial snapshot does not celebrate old leaders');
    state.individualScoreboard = [player('c', 600, 1), player('a', 500, 2), player('b', 500, 2), player('d', 0, 4)];
    createChatPanel({...props, existingPanel:panel, ranks:chatRanks(state)});
    assert.deepEqual([...panel.querySelectorAll('.message')].map(row=>row.dataset.rank), ['2','2','1',undefined]);
    celebration.update(state);
    assert(!celebration.element.hidden);
    assert(celebration.element.textContent.includes('c님이 개인 1위'));
    await new Promise(resolve=>setTimeout(resolve, 30));
    assert(celebration.element.hidden);
    celebration.reset();
    state.individualScoreboard = [player('d', 800, 1), player('c', 600, 2), player('a', 500, 3), player('b', 500, 3)];
    celebration.update(state);
    assert(celebration.element.hidden, 'reconnect establishes a baseline');
    state.individualScoreboard = [player('a', 0, 1)];
    assert.equal(chatRanks(state).size, 0);
    state.finalResults = {individualPodium:[player('c', 600, 1), player('a', 500, 2)]};
    assert.deepEqual([...chatRanks(state).keys()], ['c','a']);
  } finally { celebration.reset(); dom.window.close(); }
});

test('host confirmation cancels without sending and prevents duplicate confirmation clicks', async () => {
  const dom = new JSDOM('<body><button id="trigger">결과 확정</button></body>', {pretendToBeVisual:true});
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  dom.window.HTMLDialogElement.prototype.showModal = function() { this.setAttribute('open', ''); };
  dom.window.HTMLDialogElement.prototype.close = function() { this.removeAttribute('open'); this.dispatchEvent(new dom.window.Event('close')); };
  const { createFinalResultsDialog } = await import('../frontend/components/final-results-dialog.js');
  let requests = 0;
  let resolve;
  const ui = createFinalResultsDialog({ onConfirm: () => { requests++; return new Promise(done => {resolve=done;}); } });
  document.body.append(ui.confirmation, ui.announcement, ui.viewButton);
  const trigger = document.querySelector('#trigger');
  try {
    ui.ask(trigger);
    ui.confirmation.querySelector('.final-cancel').click();
    assert.equal(requests, 0);
    assert(!ui.confirmation.open);
    ui.ask(trigger);
    const confirm = ui.confirmation.querySelector('.final-confirm');
    confirm.click(); confirm.click();
    assert.equal(requests, 1);
    assert(confirm.disabled);
    resolve({type:'COMMAND_RESULT'});
    await new Promise(done => setImmediate(done));
    assert(!ui.confirmation.open);
  } finally { dom.window.close(); }
});

test('host can enter bonus only after main results confirmation', async () => {
  const dom = new JSDOM('<body></body>', {pretendToBeVisual:true});
  globalThis.document = dom.window.document;
  dom.window.HTMLDialogElement.prototype.showModal = function() { this.setAttribute('open', ''); };
  dom.window.HTMLDialogElement.prototype.close = function() { this.removeAttribute('open'); this.dispatchEvent(new dom.window.Event('close')); };
  const { createFinalResultsDialog } = await import('../frontend/components/final-results-dialog.js');
  let calls = 0;
  const ui = createFinalResultsDialog({onConfirm:()=>{}, onBonus:()=>{calls++;}});
  document.body.append(ui.announcement, ui.confirmation, ui.viewButton);
  const state = {role:'host', phase:'FINISHED', connected:true, finalResults:{confirmationId:'bonus-test', podium:[]}};
  try {
    ui.update(state,true);
    const button = ui.announcement.querySelector('.bonus-start');
    assert(!button.hidden && !button.disabled);
    button.click();
    assert.equal(calls,1);
    ui.update({...state, bonusGame:true, phase:'LOBBY'},true);
    assert(button.hidden);
    assert(!ui.announcement.open);
  } finally { dom.window.close(); }
});

test('host has two controls and sees the same countdown and question overlay as players', async () => {
  const html = await readFile(new URL('../frontend/index.html', import.meta.url), 'utf8');
  const dom = new JSDOM(html, {pretendToBeVisual:true});
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
  const { renderHostPanel } = await import('../frontend/components/host-panel.js');
  const { createLiveState } = await import('../frontend/live-state.js');
  const { renderBoardOverlay } = await import('../frontend/components/board-overlay.js');
  const state = createLiveState('host');
  state.connected = true;
  const controls = document.querySelector('.host-controls');
  const aside = document.querySelector('.detail-column');
  const catalog = JSON.parse(await readFile(new URL('../outputs/questions.json', import.meta.url), 'utf8'));
  const actions = {openQuestion(){}, closeRound(){}, confirmResults(){}};
  try {
    controls.hidden = false;
    renderHostPanel(aside, {state, catalog, actions}, controls);
    assert.equal(controls.querySelector('.question-preview'), null);
    assert.equal(controls.querySelectorAll('button').length, 2);
    assert(controls.querySelector('.host-end-round'));
    assert(controls.querySelector('.final-results-button'));
    assert.equal(aside.querySelector('.question-preview'), null);
    assert.equal(aside.firstElementChild.className, 'chat-panel card');
    assert(controls.compareDocumentPosition(document.querySelector('.workspace')) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING);
    const board = document.querySelector('.board');
    state.phase = 'COUNTDOWN'; state.chatMode = 'DISABLED'; state.countdownDeadline = performance.now() + 3000;
    renderBoardOverlay(board, {state,catalog});
    assert.equal(board.querySelector('.countdown-number').textContent, '3');
    state.phase = 'OPEN'; state.chatMode = 'ANSWER';
    state.selected = {id:'C1Q1',categoryId:'C1',number:1,points:100,prompt:'동시에 공개되는 문제'};
    renderBoardOverlay(board, {state,catalog});
    assert.equal(board.querySelector('.prompt').textContent, '동시에 공개되는 문제');
    assert.equal(board.querySelector('.answer-preview'), null);
  } finally { dom.window.close(); }
});

test('practice board shows one zero-point question and preserves the first chooser in the main lobby', async () => {
  const html = await readFile(new URL('../frontend/index.html', import.meta.url), 'utf8');
  const production = JSON.parse(await readFile(new URL('../outputs/questions.json', import.meta.url), 'utf8'));
  const dom = new JSDOM(html);
  globalThis.document = dom.window.document;
  const {renderQuestionBoard} = await import('../frontend/components/question-board.js');
  const {renderBoardOverlay} = await import('../frontend/components/board-overlay.js');
  const {createLiveState,applySnapshot} = await import('../frontend/live-state.js');
  const board = document.querySelector('.board');
  const grid = board.querySelector('.question-grid');
  const practice = {...production.practiceQuestion,categoryId:'PRACTICE',number:1,points:0};
  const practiceCatalog = {categories:[{id:'PRACTICE',name:'연습 문제'}],questions:[practice]};
  const mainCatalog = {...production,practiceQuestions:[practice]};
  const player = {playerId:'p1',nickname:'연습 정답자',teamId:'T1'};
  const state = Object.assign(createLiveState('host'),{connected:true,practiceGame:true});
  const choices = [];
  let entered = 0;
  const render = catalog => {
    renderQuestionBoard(grid,{state,catalog,onSelect:q=>choices.push(q.id)});
    renderBoardOverlay(board,{state,catalog,onToggleResult:()=>{},onStartMain:()=>entered++});
  };
  try {
    render(practiceCatalog);
    assert.equal(grid.querySelectorAll('.question-tile').length,1);
    assert.match(grid.textContent,/PRACTICE/);
    grid.querySelector('.question-tile').click();
    assert.deepEqual(choices,['PQ1']);
    const result = {roundId:1,questionId:'PQ1',winnerPlayerId:'p1',winnerTeamId:'T1',points:0};
    const closed = {phase:'CLOSED',roundId:1,practiceGame:true,question:practice,usedQuestions:['PQ1'],
      questionWinners:[{...player,questionId:'PQ1'}],lastResult:result,scoreboard:[],chatMode:'CHAT'};
    applySnapshot(state,{stateVersion:1,payload:closed});
    render(practiceCatalog);
    assert.match(board.querySelector('.round-winner-bonus').textContent,/첫 문제 선택권/);
    assert(!board.querySelector('.round-winner-scores'));
    board.querySelector('.practice-main-button').click();
    assert.equal(entered,1);
    applySnapshot(state,{stateVersion:2,payload:{...closed,phase:'LOBBY',practiceGame:false,question:null}});
    render(mainCatalog);
    assert.equal(grid.querySelectorAll('.question-tile').length,25);
    assert(!board.querySelector('.board-overlay'));
    assert.match(board.querySelector('.next-question-note').textContent,/연습 정답자님이 메인 게임의 첫 문제/);
    state.role='player';state.playerId='p1';
    render(mainCatalog);
    assert.match(board.querySelector('.next-question-note').textContent,/첫 문제를 골라주세요/);
  } finally {dom.window.close();}
});

test('closed results cover the board until the host returns to the question board', async () => {
  const html = await readFile(new URL('../frontend/index.html', import.meta.url), 'utf8');
  const css = await readFile(new URL('../frontend/styles.css', import.meta.url), 'utf8');
  const dom = new JSDOM(html);
  globalThis.document = dom.window.document;
  const { renderQuestionBoard } = await import('../frontend/components/question-board.js');
  const { renderBoardOverlay } = await import('../frontend/components/board-overlay.js');
  const { createLiveState } = await import('../frontend/live-state.js');
  const style = document.createElement('style');
  style.textContent = css;
  document.head.append(style);
  const board = document.querySelector('.board');
  const grid = board.querySelector('.question-grid');
  const first = {id:'C1Q1',categoryId:'C1',number:1,points:100,prompt:'First'};
  const next = {id:'C1Q2',categoryId:'C1',number:2,points:200,prompt:'Next'};
  const winner = {questionId:first.id,playerId:'p1',teamId:'T1',nickname:'정답자'};
  const catalog = {categories:[{id:'C1',name:'상식'}],questions:[first,next]};
  const state = Object.assign(createLiveState('host'), {connected:true,phase:'CLOSED',roundId:1,selected:first,
    used:new Set([first.id]),questionWinners:new Map([[first.id,winner]]),
    lastResult:{roundId:1,questionId:first.id,winnerPlayerId:'p1',winnerTeamId:'T1',points:100}});
  const selected = [];
  const render = () => {
    renderQuestionBoard(grid,{state,catalog,onSelect:q=>selected.push(q.id)});
    renderBoardOverlay(board,{state,catalog,onToggleResult:()=>{state.resultCollapsed=!state.resultCollapsed;render();}});
  };
  try {
    render();
    const result = board.querySelector('.winner-result-overlay');
    assert.equal(dom.window.getComputedStyle(result).position,'absolute');
    assert(grid.hasAttribute('inert'));
    assert.equal(dom.window.getComputedStyle(grid).visibility,'hidden');
    assert(board.querySelector('.winner-history-panel'));
    const returnButton = result.querySelector('.question-preview .secondary');
    assert.equal(returnButton.textContent,'문제판 보기');
    returnButton.click();
    assert(!result.isConnected);
    assert(!grid.hasAttribute('inert'));
    assert.equal(dom.window.getComputedStyle(grid).visibility,'visible');
    const tile = grid.querySelector('[data-question-id="C1Q2"]');
    assert(!tile.disabled);
    tile.click();
    assert.deepEqual(selected,['C1Q2']);
    assert(!board.querySelector('.board-overlay'));
    state.phase = 'COUNTDOWN'; state.countdownDeadline = performance.now()+3000;
    render();
    assert(!result.isConnected);
    assert(!grid.hasAttribute('inert'));
    assert.equal(dom.window.getComputedStyle(board.querySelector('.countdown-overlay')).position,'absolute');
    assert(!board.querySelector('.next-question-note'));
  } finally {dom.window.close();}
});

test('question start asks for metadata confirmation, cancellation sends nothing and double clicks start once', async () => {
  const dom = new JSDOM('<body><button class="question-tile" data-question-id="C1Q2">200</button></body>');
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  dom.window.HTMLDialogElement.prototype.showModal = function() { this.setAttribute('open', ''); };
  dom.window.HTMLDialogElement.prototype.close = function() { this.removeAttribute('open'); this.dispatchEvent(new dom.window.Event('close')); };
  const { createQuestionStartDialog } = await import('../frontend/components/question-start-dialog.js');
  let calls = 0;
  let resolve;
  let allowed = true;
  const question = {id:'C1Q2', number:2, points:200, prompt:'SECRET QUESTION', acceptedAnswers:['SECRET ANSWER']};
  const ui = createQuestionStartDialog({canStart:()=>allowed, onConfirm: () => {calls++; return new Promise(done=>{resolve=done;});}});
  document.body.append(ui.dialog);
  try {
    ui.ask(question, '상식');
    assert.equal(calls, 0);
    assert.equal(ui.dialog.querySelector('.question-start-summary').textContent, '상식 · 2번 문제 · 200점');
    assert(!ui.dialog.textContent.includes('SECRET'));
    ui.dialog.querySelector('.question-start-cancel').click();
    assert(!ui.dialog.open);
    assert.equal(calls, 0);
    assert.equal(document.activeElement.dataset.questionId, 'C1Q2');
    ui.ask(question, '상식');
    const confirm = ui.dialog.querySelector('.question-start-confirm');
    confirm.click(); confirm.click();
    assert.equal(calls, 1);
    assert(confirm.disabled);
    resolve({type:'COMMAND_RESULT'});
    await new Promise(done=>setImmediate(done));
    assert(!ui.dialog.open);
    ui.ask(question, '상식');
    allowed = false;
    ui.update();
    assert(!ui.dialog.open);
    assert.equal(calls, 1);
  } finally { dom.window.close(); }
});
