# 3단계 HTTP·순수 WebSocket 계약

`npm start`는 Spring Boot 서버와 프론트를 함께 실행합니다. 기존 엔진 사용법은 [README.md](README.md), 전체 실행법은 [프로젝트 README](../README.md)를 참고하세요.

## 인증과 경로

- `/player`: 공개 참가자 페이지, `/host`: 비밀번호 모달, `/host/admin`: 진행자 쿠키 검증 후 제공.
- `POST /api/host/login`: `{ "password": "..." }`. 같은 Origin만 허용하며 서버의 `HOST_PASSWORD`와 비교합니다. 성공 시 HttpOnly·SameSite 쿠키를 발급합니다. 8시간 만료, 새 로그인은 기존 쿠키를 무효화합니다. 1분 내 비밀번호 실패 5회 후 잠시 거절합니다.
- `POST /api/host/logout`: 같은 Origin에서만 허용하며 HTTP·WebSocket 진행자 권한을 무효화합니다.
- `/api/player/catalog`: 문제판 데이터만 제공합니다. 문구와 정답을 포함하지 않습니다.
- `/api/host/catalog`: 진행자 인증을 확인하되 참가자와 동일한 문제판 데이터만 제공합니다.
- `/ws`: 네이티브 WebSocket. Spring 기본 동일 Origin 정책을 유지합니다. STOMP·SockJS는 사용하지 않습니다.

## 요청

```json
{
  "type": "SUBMIT_ANSWER",
  "requestId": "새 요청마다 고유한 문자열",
  "roundId": 1,
  "payload": { "answer": "1" }
}
```

| type | payload | 설명 |
| --- | --- | --- |
| `JOIN` | `nickname`, `teamId` | T1~T10 중 하나. 서버가 playerId·토큰 생성 |
| `RECONNECT` | `playerId`, `token` | 검증 후 기존 점수·팀·남은 횟수 복원, 이전 연결 해제 |
| `HOST_AUTH` | 빈 객체 또는 `password` | 웹 로그인 쿠키가 유효하면 비밀번호 재전송 불필요. 직접 프로토콜 접속은 비밀번호로 인증 가능 |
| `GET_STATE` | 빈 객체 | 권한별 전체 스냅샷 |
| `SELECT_QUESTION` | `questionId` | 진행자만 가능 |
| `START_QUESTION` | 빈 객체 | 진행자만 가능. 3초 COUNTDOWN 시작 |
| `CHAT` | `message` | 입장한 참가자만 가능. LOBBY·READY·CLOSED에서 일반 채팅 |
| `GET_CHAT_HISTORY` | `playerId` | 진행자·입장한 참가자가 해당 유저의 전체 공개 기록 조회 |
| `SUBMIT_ANSWER` | `answer` | 최상위 roundId 필수. playerId·teamId는 세션에서 결정 |
| `END_ROUND` | 빈 객체 | 최상위 roundId 필수. 진행자만 가능 |
| `FINISH_GAME` | 빈 객체 | 진행자만 가능, OPEN에서는 거절 |
| `CONFIRM_RESULTS` | 빈 객체 | 진행자만 가능. 어느 상태에서든 게임을 종료하고 해당 큐 처리 시점의 순위를 확정 |

type·requestId·payload는 필수입니다. requestId는 100자 이하, nickname은 20자 이하, 답안은 비어 있지 않은 100자 이하입니다. 문자열 정답은 앞뒤 공백만 제거해 정확히 비교합니다. 잘못된 메시지에는 requestId(해석 불가면 null)와 오류 코드를 응답하며 반복 오류 시 연결을 종료합니다. WebSocket 메시지 한도는 8KiB입니다.

## 이벤트

모든 이벤트에는 `type`, `requestId`(방송은 null), 고유 `eventId`, `stateVersion`, `serverTime`(epoch ms), `payload`가 있습니다.

- `JOINED`: playerId·nickname·teamId·token. 토큰은 최초 입장 연결에만 제공합니다.
- `RECONNECTED`: playerId·nickname·teamId. 토큰 원문은 다시 제공하지 않습니다.
- `HOST_AUTHENTICATED`: 진행 권한 획득. 새 진행자 연결은 이전 연결에 `AUTH_REPLACED`를 보냅니다.
- `COMMAND_RESULT`: 관리 명령의 엔진 결과.
- `ANSWER_RECEIVED`: 승인 접수 여부·접수 순번. 이 이벤트만으로 승리를 확정하지 않습니다.
- `ANSWER_RESULT`: 본인 판정 코드·득점·팀 점수. 승인 오답은 WRONG_ANSWER, 최초 정답은 CORRECT_ANSWER입니다. `remainingAttempts`는 호환성을 위해 -1(무제한)을 반환합니다.
- `QUESTION_SELECTED`, `QUESTION_STARTED`, `ROUND_ENDED`, `GAME_FINISHED`: 해당 판정 시점의 권한별 상태.
- `ROUND_WINNER_HISTORY`: 정답 판정 직후 한 번 방송하는 해당 정답자의 전체 공개 메시지 기록(정답 시점까지). roundId·questionId·playerId·correctMessageId·messages를 포함하며 correctMessageId는 실제 최초 유효 정답 메시지를 가리킵니다. 동일 라운드의 명시적 상태 조회 및 재접속 시에는 `STATE_SNAPSHOT.winnerHistory`로 제공하며 일반 실시간 스냅샷에는 반복해서 넣지 않습니다.
- `QUESTION_COUNTDOWN`: COUNTDOWN 상태와 countdownId·countdownStartedAt·questionOpensAt을 포함한 권한별 상태. 참가자에게는 문제 문구·정답을 제외합니다. QUESTION_STARTED는 실제 OPEN 전환 때만 전송합니다.
- `CHAT_RESULT`: 본인 일반 채팅의 accepted·code·승인 시 messageId. 같은 요청 재전송에는 최초 결과만 반환합니다.
- `CHAT_HISTORY`: 요청자에게만 playerId·nickname·messages(해당 유저의 전체 공개 메시지, serverTime 포함)를 반환합니다. 서버 재시작 시 기록은 초기화됩니다.
- `CHAT_MESSAGE`: 일반 채팅·답안 공용 기록의 messageId·playerId·nickname·message. playerId는 본인 메시지 좌우 정렬용 메타데이터이며 UI에는 닉네임·메시지만 표시합니다. 형식·권한 검증을 통과해 엔진에 전달한 CHAT·SUBMIT_ANSWER의 메시지를 방 전체에 한 번 방송합니다. 판정상 거절도 원문은 표시하되 재전송은 추가 방송하지 않습니다. 결과 코드는 이 공개 메시지에 포함하지 않습니다.
- `SCOREBOARD_UPDATED`: 정답 득점 후 10개 팀의 teamId·teamName·score·rank.
- `STATE_SNAPSHOT`: phase·roundId·usedQuestions·question·scoreboard·individualScoreboard·me·remainingAttempts·lastResult·connectedPlayers. `individualScoreboard`에는 등록한 모든 참가자의 playerId·nickname·teamId·score·rank가 포함됩니다. 정답 시 팀 및 개인 점수를 같은 상태 버전에서 제공합니다.
- `RESULTS_CONFIRMED`: 확정 시점의 전체 상태를 모두에게 방송합니다. `finalResults`에 confirmationId·confirmedAt·podium·individualPodium을 포함하며 STATE_SNAPSHOT에도 같은 값을 제공합니다. 각 podium은 경쟁 순위가 1~3인 수상자이며 개인 0점은 제외합니다. 중복 확정은 기존 결과를 반환하고 다시 방송하지 않습니다.
- 스냅샷에는 countdown·chatMode·recentChats도 포함합니다. chatMode는 CHAT·DISABLED·ANSWER·READ_ONLY이며 최근 일반 채팅은 최대 100개입니다. CHAT의 최대 200자·1초 간격은 답안 제한과 별개입니다.
- `ERROR`: code와 가능한 경우 remainingAttempts(-1). BAD_REQUEST, UNAUTHORIZED, INVALID_TOKEN, NICKNAME_TAKEN, RATE_LIMITED, ROUND_MISMATCH, ROUND_CLOSED, SERVER_BUSY 등이 있습니다.

클라이언트는 과거 버전의 스냅샷으로 되돌아가지 않습니다. 같은 판정에서 여러 종류의 이벤트가 같은 버전을 가질 수 있으므로 이벤트 식별에는 eventId를 사용합니다. 동일 답안 요청 재전송의 ANSWER_RESULT는 최초 엔진 결과를 그대로 반환합니다. 이 경우 과거 결과 버전을 가질 수 있지만 최신 STATE_SNAPSHOT을 함께 제공합니다.

진행자·참가자 모두 실제 공개 후에만 문제를 보고 정답 목록은 라운드 종료 후에만 받습니다. 중계 화면의 사전 노출을 막기 위해 진행자 카탈로그·스냅샷에도 예외를 두지 않습니다. 참가자가 직접 제출한 정답·오답 원문은 모두 공용 채팅으로 공개합니다. 공개하지 않고 게임을 종료한 선택 문제는 참가자에게 노출하지 않습니다. 토큰·비밀번호는 공개 기록에 포함하지 않습니다. 스냅샷의 recentChats는 일반 채팅과 답안을 합친 최근 100개 공용 기록이며, 채팅 UI에는 닉네임과 메시지만 표시합니다. 본인 판정 응답은 내부 상태 갱신용으로 유지하고 접수·판정 결과 문구는 채팅에 표시하지 않습니다.

## 순서·격리·종료

핸들러의 단일 등록 경로가 인증·형식을 확인하고 엔진 큐에 명령을 등록합니다. 엔진은 `Outcome`으로 판정과 그 시점의 불변 스냅샷을 함께 반환합니다. 별도 게시 작업자가 등록 순서대로 결과를 읽으므로 늦게 읽은 현재 상태를 과거 이벤트로 잘못 전달하지 않습니다.

결과 게시 대기열은 1,024개, 연결별 송신 큐는 256개로 제한합니다. 송신 큐가 넘치거나 3초 이상 송신이 막히면 해당 연결을 종료하고 재접속 스냅샷으로 복구합니다. 각 연결에는 독립적인 가상 스레드 송신 작업자가 있어 느린 연결이 게임 판정과 다른 연결의 송신을 막지 않습니다. 판정은 송신 실패로 되돌리지 않습니다.

종료 시 게시 작업자·연결·송신 작업자·게임 엔진을 정리합니다. 참가자 토큰 검증값·게임 상태는 메모리에만 보관하므로 서버 재시작 후 기존 참가자 토큰은 유효하지 않습니다. 재시작 복구는 5단계에서 구현합니다.

공개 스케줄러는 카운트다운이 시작되면 3초 공개 예정 시각에 REVEAL_QUESTION을 서버 내부에서만 등록합니다. 엔진은 단조 시각 경과와 countdownId를 다시 확인합니다. 게시 대기열·엔진 큐가 일시 포화이거나 아직 3초가 지나지 않았다면 재시도하고, 이미 공개되었거나 다른 카운트다운이면 폐기합니다. COUNTDOWN 중 CHAT·답안은 각각 CHAT_DISABLED·QUESTION_NOT_OPEN으로 거절하며 실제 OPEN 전환 전에는 입력을 허용하지 않습니다.

구현 참고: [Spring WebSocket API 공식 문서](https://docs.spring.io/spring-framework/reference/6.2/web/websocket/server.html).

결과 확정과 답안은 같은 FIFO에서 처리합니다. 확정보다 앞선 유효 정답만 점수에 반영하고, 이후 답안은 점수를 바꾸지 않습니다. COUNTDOWN 중 확정하면 예약 공개는 무효가 되고, OPEN 중 확정하면 진행 라운드는 무승자로 닫습니다. 이미 FINISHED인 게임도 아직 결과를 확정하지 않았다면 발표할 수 있습니다. 결과는 메모리 보관이며 재시작 후 영속 복구는 이번 LAN 이벤트의 필수 범위가 아닙니다.
