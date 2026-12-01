# 2단계 게임 엔진

Java 21 표준 라이브러리만 사용하는 게임 엔진입니다. `npm test`로 1단계 카탈로그 검사와 2단계 엔진 검사를 함께 실행합니다. 엔진 외부에 구현한 3단계 WebSocket·인증·프론트 연동은 [WEBSOCKET.md](WEBSOCKET.md)를 참고하세요. 파일 저장은 아직 구현하지 않았습니다.

## 코드 위치

| 파일 | 역할 |
| --- | --- |
| `src/main/java/quiz/GameCommand.java` | 참가자 등록과 진행·제출 명령 |
| `src/main/java/quiz/GameState.java` | 상태·결과 코드·불변 스냅샷·점수판·관측 지표 |
| `src/main/java/quiz/GameEngine.java` | 직렬 접수, 1,024칸 큐, 단일 작업자 판정 |
| `src/test/java/quiz/GameEngineTest.java` | 동시성·시간 경계·상태 전이·종료·큐 포화 시험 |

## 사용 예

```java
var catalog = QuestionCatalog.load(Path.of("outputs/questions.json"));
try (var engine = new GameEngine(catalog)) {
    engine.submit(GameCommand.register("join-1", "player-1", "닉네임", "T1"))
            .get(5, TimeUnit.SECONDS);
    engine.submit(GameCommand.select("select-1", "C1Q1"))
            .get(5, TimeUnit.SECONDS);
    engine.submit(GameCommand.host(GameCommand.Type.START_QUESTION, "start-1", 0))
            .get(5, TimeUnit.SECONDS);

    // WebSocket 서버는 스케줄러로 수행한다. 엔진 단독 사용 시에도 3초 후 내부 공개 명령이 필요하다.
    String countdownId = engine.snapshot().countdown().countdownId();
    Thread.sleep(3000);
    engine.submit(GameCommand.reveal(countdownId)).get(5, TimeUnit.SECONDS);

    long roundId = engine.snapshot().roundId();
    Future<GameState.Result> reply = engine.submit(
            GameCommand.answer("answer-1", "player-1", roundId, "1"));
    GameState.Result result = reply.get(5, TimeUnit.SECONDS);
    GameState.Snapshot state = engine.snapshot();
}
```

`submit`의 반환 자체는 판정 완료를 뜻하지 않습니다. 응답 `Future`가 완료되면 해당 판정 상태가 불변 스냅샷에 게시되어 있습니다. 그 사이 다른 명령도 처리될 수 있으므로 현재 스냅샷 버전은 응답 버전보다 높을 수 있습니다. 큐 미등록은 `sequence = 0`과 `SERVER_BUSY` 또는 `ENGINE_STOPPED`로 구분합니다.

답안 재전송은 같은 참가자·라운드·요청 ID의 최초 판정 결과를 그대로 반환합니다. 따라서 재전송 결과의 접수 순번과 상태 버전은 최초 응답과 같습니다. 새 제출은 새 요청 ID를 사용합니다. 결과는 엔진 인스턴스 수명 동안 보관합니다.

## 동작 규칙

- 서버가 한 등록 경로에서 접수 순번과 단조 시각을 기록하고 FIFO 큐에 넣습니다. 클라이언트 시각은 받지 않습니다.
- START_QUESTION은 COUNTDOWN을 시작합니다. 3초 경과 후 서버 스케줄러가 같은 큐에 REVEAL_QUESTION을 등록해야 OPEN으로 전환합니다. 순수 엔진은 스케줄러나 네트워크를 직접 실행하지 않습니다.
- 일반 CHAT은 LOBBY·READY·CLOSED에서만 승인합니다. 최대 200자·0.1초 간격이며 답안 횟수와 독립적입니다. 최근 100개를 스냅샷으로 제공하고 같은 요청 재전송은 추가 방송하지 않습니다.
- 채팅과 답안 입력을 합산해 3초 내 10회를 초과하면 해당 참가자의 제출을 20초간 제한합니다. REACT는 메시지 ID와 UP/DOWN/HEART/SKULL 종류를 받으며 참가자별 메시지당 하나의 반응을 토글합니다.
- 참가자는 T1~T10 중 하나에 등록됩니다. 이미 등록한 참가자의 팀은 변경할 수 없습니다.
- 참가자·라운드별 제출 횟수 제한은 없으며, 승인 접수 간격은 최소 100ms입니다. 99ms는 거절하고 100ms는 허용합니다. 거절·재전송은 기준 시각을 갱신하지 않습니다.
- 오답은 점수 차감이 없습니다. 최초 유효 정답에서 제출자·팀을 기록하고 팀 점수 지급과 CLOSED 전환을 같은 작업에서 처리합니다.
- 10개 팀 점수판은 0점 팀도 포함합니다. 동점은 1, 1, 3 경쟁 순위를 사용하고, 동점 팀의 표시 순서는 팀 번호순입니다.
- `snapshot()`은 변경 불가능한 상태를 반환합니다. 정답 목록은 포함하지 않습니다. 참가자별 공개 범위·공개 전 문제 숨김 등은 3단계 서버 어댑터에서 필터링해야 합니다.
- `metrics()`는 큐 길이·최대 관측 길이·접수 수·BUSY 수·처리 수·최근/최대 대기 시간을 제공합니다.
- `close()`는 신규 접수를 중단하고 작업자를 종료합니다. 처리 중인 명령은 완료하고 대기 중인 명령에는 ENGINE_STOPPED를 반환합니다. 같은 인스턴스를 다시 시작하지 않으며 새 게임은 새 인스턴스를 생성합니다.

엔진은 신뢰할 수 있는 서버 내부 API입니다. 3단계에서 세션의 playerId를 답안에 연결하고, 인증된 진행자만 관리 명령을 등록하도록 해야 합니다. 파일 저장·WebSocket 송신·사용자 콜백을 작업자에서 실행하지 않습니다. 외부 결과 처리는 별도 실행기에서 수행합니다.

## 검증 범위

- 25문제 임의 순서마다 60명 동시 정답: 최초 접수 1명 승리, 1회 지급, 총 7,500점
- 정상 참가자 60명의 3회 제출: 180건 처리, BUSY 없음, 오답 점수 변화 없음
- 동일 요청의 승인·거절·승리 결과 재사용, 다음 라운드에서도 중복 변경 없음
- 99ms/100ms 및 처리 지연 후에도 접수 시각 기준 유지
- 수동 종료와 정답의 실제 경쟁 20회, 큐 등록 순서와 결과 일치
- 1,024칸 포화 및 FIFO 처리, 종료 시 대기 요청 해소, 종료와 접수 경쟁
- 잘못된 상태·문제·팀·닉네임·답안·과거 라운드, 공동 순위와 불변 스냅샷

이 결과는 엔진 내부 시험입니다. 네트워크 연결·브라우저·실제 행사 부하 검증은 3단계 이후에 수행합니다.
