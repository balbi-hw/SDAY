// Developer verification: isolated server, real k6, one manually simulated host.
// node scripts/load/smoke.mjs path/to/k6.exe [path/to/server.jar]
import { spawn } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const k6 = process.argv[2];
if (!k6) throw new Error('Pass the k6 executable path');
const jar = process.argv[3] || 'backend/target/quiz-room-1.0.0.jar';
const report = resolve('outputs/load-tests/smoke-' + Date.now());
await mkdir(report, { recursive: true });
const server = spawn('java', ['-jar', jar, '--server.port=0', '--server.address=127.0.0.1'], {
  env: { ...process.env, HOST_PASSWORD: 'isolated-load-smoke' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let host, load;
const timers = [];
try {
  const port = await new Promise((resolvePort, reject) => {
    let output = '';
    const timeout = setTimeout(
      () => reject(new Error('Server startup timed out: ' + output)),
      30000,
    );
    timers.push(timeout);
    server.stdout.on('data', (chunk) => {
      output += chunk;
      const match = output.match(/Tomcat started on port (\d+)/);
      if (match) {
        clearTimeout(timeout);
        resolvePort(Number(match[1]));
      }
    });
    server.stderr.on('data', (chunk) => {
      output += chunk;
    });
    server.on('error', reject);
    server.on('exit', (code) => reject(new Error(`Server exited ${code}: ${output}`)));
  });
  console.log(`Isolated server on ${port}; report ${report}`);
  host = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const requests = new Map();
  let seq = 0,
    roundId = 0;
  host.addEventListener('message', ({ data }) => {
    const event = JSON.parse(data);
    if (event.payload?.roundId) roundId = event.payload.roundId;
    const waiting = requests.get(event.requestId);
    if (waiting) {
      requests.delete(event.requestId);
      clearTimeout(waiting.timer);
      if (event.type === 'ERROR') waiting.reject(new Error(JSON.stringify(event)));
      else waiting.resolve(event);
    }
  });
  await new Promise((resolveOpen, reject) => {
    host.addEventListener('open', resolveOpen);
    host.addEventListener('error', reject);
  });
  function command(type, payload = {}) {
    return new Promise((resolveCommand, reject) => {
      const requestId = `smoke-${++seq}`;
      const timer = setTimeout(() => reject(new Error('Missing response: ' + type)), 5000);
      timers.push(timer);
      requests.set(requestId, { resolve: resolveCommand, reject, timer });
      host.send(JSON.stringify({ type, requestId, payload, roundId }));
    });
  }
  await command('HOST_AUTH', { password: 'isolated-load-smoke' });
  load = spawn(
    k6,
    [
      'run',
      '--no-usage-report',
      '-e',
      `SERVER_URL=ws://127.0.0.1:${port}/ws`,
      '-e',
      'USERS=60',
      '-e',
      'SECONDS=30',
      '-e',
      'WARMUP_SECONDS=3',
      '-e',
      'DRAIN_SECONDS=5',
      '-e',
      `SUMMARY_PATH=${report}/summary.json`,
      'scripts/load/quiz.k6.js',
    ],
    {
      env: { ...process.env, K6_WEB_DASHBOARD: 'false' },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  load.stdout.pipe(process.stdout);
  load.stderr.pipe(process.stderr);
  const exited = new Promise((resolveExit, reject) => {
    load.on('exit', resolveExit);
    load.on('error', reject);
  });
  const wait = (ms) =>
    new Promise((resolveWait) => {
      timers.push(setTimeout(resolveWait, ms));
    });
  const catalog = JSON.parse(await readFile('outputs/questions.json', 'utf8'));
  await wait(6000);
  await command('SELECT_QUESTION', { questionId: catalog.questions[0].id });
  await command('START_QUESTION');
  await wait(6500);
  await command('END_ROUND');
  await wait(3500);
  await command('CONFIRM_RESULTS');
  const exitCode = await exited;
  assert.ok([0, 99].includes(exitCode), `k6 execution failed: ${exitCode}`);
  const summary = JSON.parse(await readFile(`${report}/summary.json`, 'utf8'));
  assert.equal(summary.delivery.passed, true, JSON.stringify(summary.delivery));
  for (const name of [
    'quiz_errors',
    'quiz_request_timeouts',
    'quiz_unexpected_disconnects',
    'quiz_duplicate_messages',
  ]) {
    assert.equal(summary.k6.metrics[name].values.count, 0, name);
  }
  assert.equal(summary.coverage.answerResults, 180);
  assert.equal(summary.coverage.finalResultObservations, 60);
  assert.equal(summary.passed, exitCode === 0, 'Summary must agree with latency thresholds');
  console.log(
    'Functional verification passed: 60 connections, 180 answers, complete fanout, 60 final results.',
  );
  console.log(
    `Performance thresholds: ${summary.passed ? 'PASS' : 'FAIL (inspect report; thresholds unchanged)'}`,
  );
} finally {
  timers.forEach(clearTimeout);
  host?.close();
  if (load && load.exitCode === null) load.kill();
  server.kill();
}
