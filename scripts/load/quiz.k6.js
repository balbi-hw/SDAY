import { WebSocket } from 'k6/websockets';
import { Counter, Rate, Trend } from 'k6/metrics';
import { setInterval, clearInterval, setTimeout, clearTimeout } from 'k6/timers';

function number(name, fallback, min) {
  const value = Number(__ENV[name] || fallback);
  if (!Number.isFinite(value) || value < min) throw new Error(`${name} must be >= ${min}`);
  return value;
}
const users = number('USERS', 60, 1);
if (!Number.isInteger(users)) throw new Error('USERS must be an integer');
const seconds = number('SECONDS', 600, 30);
const warmup = number('WARMUP_SECONDS', 10, 2) * 1000;
const drain = number('DRAIN_SECONDS', 10, 2) * 1000;
if (warmup + drain >= seconds * 1000) throw new Error('SECONDS must exceed warmup + drain');
const chatInterval = number('CHAT_INTERVAL_MS', 3000, 1100);
const answerInterval = number('ANSWER_INTERVAL_MS', 200, 100);
const answerText = __ENV.ANSWER_TEXT || '__LOAD_TEST_WRONG__';
if (answerText.length > 50) throw new Error('ANSWER_TEXT must be at most 50 characters');
const url = __ENV.SERVER_URL || 'ws://127.0.0.1:3000/ws';
if (!/^wss?:\/\//.test(url)) throw new Error('SERVER_URL must start with ws:// or wss://');

const joined = new Counter('quiz_joined');
const late = new Counter('quiz_late_joins');
const errors = new Counter('quiz_errors');
const disconnects = new Counter('quiz_unexpected_disconnects');
const timeouts = new Counter('quiz_request_timeouts');
const sent = new Counter('quiz_public_sent');
const received = new Counter('quiz_public_received');
const duplicates = new Counter('quiz_duplicate_messages');
const answerResults = new Counter('quiz_answer_results');
const rounds = new Counter('quiz_rounds_observed');
const results = new Counter('quiz_final_results_observed');
const rejected = new Counter('quiz_rule_rejections');
const success = new Rate('quiz_join_success');
const latency = new Trend('quiz_request_ms', true);
const broadcast = new Trend('quiz_broadcast_ms', true);

export const options = {
  scenarios: {
    participants: {
      executor: 'per-vu-iterations',
      vus: users,
      iterations: 1,
      maxDuration: `${seconds + 30}s`,
      gracefulStop: '5s',
    },
  },
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
  thresholds: {
    quiz_join_success: ['rate==1'],
    quiz_joined: [`count==${users}`],
    quiz_errors: ['count==0'],
    quiz_late_joins: ['count==0'],
    quiz_unexpected_disconnects: ['count==0'],
    quiz_request_timeouts: ['count==0'],
    quiz_duplicate_messages: ['count==0'],
    quiz_public_sent: ['count>0'],
    quiz_request_ms: ['p(95)<300', 'p(99)<1000'],
    quiz_broadcast_ms: ['p(95)<300', 'p(99)<1000'],
  },
};

export function setup() {
  const run = Date.now().toString(36);
  console.log(
    `Run ${run}: ${users} participants -> ${url}. Open a question manually after ${warmup / 1000}s.`,
  );
  return { run, start: Date.now() };
}

export default function (test) {
  const end = test.start + seconds * 1000;
  const activeAt = test.start + warmup;
  const stopSending = end - drain;
  const pending = new Map();
  const answered = new Set();
  const seen = new Set();
  let sequence = 0,
    admitted = false,
    completed = false,
    phase = '',
    roundId = 0;
  let lastVersion = -1,
    answerRound = 0,
    attempts = 0,
    nextAnswer = 0;
  let nextChat = activeAt + (((__VU - 1) % users) * chatInterval) / users;
  let lastLoggedPhase = '',
    finalSeen = false;
  let tick, deadline;
  // Zero samples ensure idle error counters still exist in reports/thresholds.
  for (const metric of [
    errors,
    late,
    disconnects,
    timeouts,
    duplicates,
    sent,
    received,
    answerResults,
    rounds,
    results,
    rejected,
    joined,
  ])
    metric.add(0);
  const socket = new WebSocket(url);

  function send(type, payload = {}, round) {
    const requestId = `${test.run}-${__VU}-${++sequence}`;
    pending.set(requestId, { type, at: Date.now() });
    socket.send(JSON.stringify({ type, requestId, payload, ...(round ? { roundId: round } : {}) }));
  }
  function message(type) {
    // Timestamp is from this load-generator PC, not the server clock.
    const text = `k6|${test.run}|${__VU}|${sequence + 1}|${Date.now()}|${type === 'CHAT' ? 'chat' : answerText}`;
    sent.add(1);
    send(type, type === 'CHAT' ? { message: text } : { answer: text }, roundId);
  }
  function finish(expected) {
    if (completed) return;
    completed = true;
    clearInterval(tick);
    clearTimeout(deadline);
    // Unanswered work must not disappear when a connection closes.
    timeouts.add(pending.size);
    pending.clear();
    if (!admitted) success.add(false);
    if (!expected) disconnects.add(1);
  }
  function fail(code) {
    errors.add(1, { code });
    if (__VU === 1) console.warn(`Server error: ${code}`);
  }

  socket.addEventListener('open', () => {
    send('JOIN', { nickname: `k6-${test.run}-${__VU}`, teamId: `T${((__VU - 1) % 9) + 1}` });
  });
  socket.addEventListener('message', ({ data }) => {
    let event;
    try {
      event = JSON.parse(data);
    } catch {
      fail('INVALID_JSON');
      return;
    }
    const body = event.payload || {};
    if (event.type === 'JOINED' && !admitted) {
      admitted = true;
      joined.add(1);
      success.add(true);
      if (Date.now() >= activeAt) late.add(1);
      send('GET_STATE');
    }
    const request = pending.get(event.requestId);
    if (request && event.type !== 'ANSWER_RECEIVED') {
      latency.add(Date.now() - request.at, { command: request.type });
      pending.delete(event.requestId);
      if (event.type === 'ANSWER_RESULT') {
        answerResults.add(1);
        answered.add(event.requestId);
      }
      // Phase changes can legitimately race with in-flight requests.
      if (
        body.accepted === false ||
        event.type === 'ERROR' ||
        (event.type === 'ANSWER_RESULT' && !['WRONG_ANSWER', 'CORRECT_ANSWER'].includes(body.code))
      ) {
        const expected = [
          'QUESTION_NOT_OPEN',
          'ROUND_NOT_OPEN',
          'STALE_ROUND',
          'ROUND_MISMATCH',
          'CHAT_DISABLED',
          'GAME_FINISHED',
          'ROUND_CLOSED',
        ];
        if (expected.includes(body.code)) rejected.add(1, { code: body.code });
        else fail(body.code || 'REJECTED');
      }
    } else if (event.type === 'ERROR' && !request) {
      // The server follows a rejected ANSWER_RESULT with an ERROR for the same request.
      if (!answered.has(event.requestId)) fail(body.code || 'UNSOLICITED_ERROR');
    }
    if (event.type === 'CHAT_MESSAGE' && typeof body.message === 'string') {
      const parts = body.message.split('|');
      if (parts[0] === 'k6' && parts[1] === test.run) {
        const key = parts.slice(1, 4).join('|');
        if (seen.has(key)) duplicates.add(1);
        else {
          seen.add(key);
          received.add(1);
          broadcast.add(Math.max(0, Date.now() - Number(parts[4])));
        }
      }
    }
    // State-bearing events have the same view payload as STATE_SNAPSHOT.
    if (body.phase && event.stateVersion >= lastVersion) {
      lastVersion = event.stateVersion;
      phase = body.phase;
      roundId = body.roundId;
      if (phase === 'OPEN' && roundId !== answerRound) {
        answerRound = roundId;
        attempts = 0;
        nextAnswer = Date.now();
        rounds.add(1);
      }
      if (body.finalResults && !finalSeen) {
        finalSeen = true;
        results.add(1);
      }
      if (__VU === 1 && phase !== lastLoggedPhase) {
        console.log(`Phase ${phase}, round ${roundId}, connected ${body.connectedPlayers}`);
        lastLoggedPhase = phase;
      }
    }
  });
  socket.addEventListener('error', () => fail('WEBSOCKET_ERROR'));
  socket.addEventListener('close', () => finish(completed));
  tick = setInterval(() => {
    const now = Date.now();
    for (const [id, request] of pending) {
      if (now - request.at > 5000) {
        pending.delete(id);
        timeouts.add(1, { command: request.type });
      }
    }
    if (!admitted || socket.readyState !== 1 || now < activeAt || now >= stopSending) return;
    if (['LOBBY', 'READY', 'CLOSED'].includes(phase) && now >= nextChat) {
      message('CHAT');
      nextChat = now + chatInterval;
    } else if (phase === 'OPEN' && attempts < 3 && now >= nextAnswer) {
      message('SUBMIT_ANSWER');
      attempts++;
      nextAnswer = now + answerInterval;
    }
  }, 100);
  deadline = setTimeout(
    () => {
      finish(true);
      socket.close();
    },
    Math.max(1, end - Date.now()),
  );
}

export function handleSummary(data) {
  const count = (name) => data.metrics[name]?.values.count || 0;
  const expected = count('quiz_public_sent') * users;
  const actual = count('quiz_public_received');
  const valid =
    count('quiz_joined') === users &&
    count('quiz_late_joins') === 0 &&
    count('quiz_unexpected_disconnects') === 0;
  const thresholdsPassed = Object.values(data.metrics).every((metric) =>
    Object.values(metric.thresholds || {}).every((threshold) => threshold.ok),
  );
  const deliveryPassed = valid && expected > 0 && expected === actual;
  const report = {
    passed: thresholdsPassed && deliveryPassed && count('quiz_answer_results') > 0,
    delivery: {
      validCohort: valid,
      expected,
      received: actual,
      difference: expected - actual,
      passed: deliveryPassed,
    },
    coverage: {
      answerResults: count('quiz_answer_results'),
      roundObservations: count('quiz_rounds_observed'),
      finalResultObservations: count('quiz_final_results_observed'),
    },
    note: 'Delivery totals require every VU joined before warmup and stayed connected. No rounds means answer handling was NOT tested. Threshold exit code does not include this summary-only fanout comparison.',
    k6: data,
  };
  const trend = (name) => {
    const values = data.metrics[name]?.values;
    return values
      ? `p95=${values['p(95)']?.toFixed(1)}ms, p99=${values['p(99)']?.toFixed(1)}ms`
      : 'no samples';
  };
  const text = [
    `\nQuiz load test: ${report.passed ? 'PASS' : 'FAIL / INCOMPLETE'}`,
    `Joined ${count('quiz_joined')}/${users}; errors ${count('quiz_errors')}; timeouts ${count('quiz_request_timeouts')}; unexpected disconnects ${count('quiz_unexpected_disconnects')}`,
    `Request ${trend('quiz_request_ms')}`,
    `Broadcast ${trend('quiz_broadcast_ms')}`,
    `Delivery ${actual}/${expected}; duplicate ${count('quiz_duplicate_messages')}; cohort valid=${valid}`,
    `Answer results ${report.coverage.answerResults}; final result observations ${report.coverage.finalResultObservations}`,
    report.coverage.answerResults
      ? ''
      : 'WARNING: No answer results. Open a question manually during the next run.',
    'See summary.json for threshold results and coverage.\n',
  ]
    .filter(Boolean)
    .join('\n');
  return { stdout: text, [__ENV.SUMMARY_PATH || 'summary.json']: JSON.stringify(report, null, 2) };
}
