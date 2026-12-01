# SSAFY Quiz Room

약 60명이 동시에 참여하는 실시간 팀 대항 퀴즈 서비스입니다.

네트워크 통신과 Java 동시성 제어를 학습하고, 교육 과정의 레크리에이션에 적용하기 위해 개발한 개인 프로젝트입니다. TCP 소켓을 학습하며 얻은 통신 개념을 HTTP와 WebSocket 기반 웹 서비스로 확장했습니다.

## 주요 기능

- 진행자 화면에서 문제 선택, 카운트다운, 라운드 종료 및 결과 확정
- 참가자 10개 팀 선택, 실시간 정답 제출 및 채팅
- 첫 번째 유효 정답자에게 점수를 부여하며 팀별·개인별 순위를 동시에 집계
- 이미지·음악·텍스트 문제, 연습 문제 및 보너스 스테이지
- 채팅 필터링, 도배 제한, 메시지 리액션 및 정답자 연출
- 연결 복구 시 참가자 정보와 최신 게임 상태 복원

## 기술 스택

| 영역 | 기술 |
| --- | --- |
| Backend | Java 21, Spring Boot 3.5.7 |
| Frontend | HTML, CSS, Vanilla JavaScript |
| Network | HTTP, WebSocket (STOMP 미사용) |
| State | Java In-Memory, BlockingQueue, Immutable Snapshot |
| Build | Maven, npm, PowerShell |
| Test | Java, JUnit/Spring Boot Test, Node.js, jsdom, k6 |

## 시스템 설계

```mermaid
flowchart TD
    A[참가자 / 진행자] --> B[HTTP / WebSocket]
    B --> C[Spring Boot Web Adapter]
    C --> D[게임 명령 큐]
    D --> E[단일 GameEngine Worker]
    E --> F[불변 상태 스냅샷]
    F --> C
    C --> G[연결별 송신 큐]
    G --> A
```

### 동시성 제어와 상태 일관성

여러 참가자가 동시에 정답을 제출할 때, 두 명 이상에게 점수가 부여되는 경쟁 상태를 방지하는 것이 핵심 과제였습니다.

`GameEngine`은 수신한 명령을 용량 1,024의 `ArrayBlockingQueue`에 저장하고 단일 워커에서 순차적으로 처리합니다. 게임 상태의 변경은 이 워커만 수행하므로 정답 판정과 점수 반영이 하나의 처리 흐름에서 완료됩니다. 중복 요청은 요청 식별자를 통해 다시 반영되지 않도록 처리합니다.

처리 후에는 컬렉션을 방어적으로 복사한 불변 `Snapshot`을 생성하고 `volatile` 참조로 공개합니다. 네트워크 계층은 변경 중인 상태에 접근하는 대신 완성된 스냅샷을 읽습니다.

또한 연결별 제한된 FIFO 송신 큐와 Java 21 가상 스레드를 이용해 네트워크 송신을 게임 엔진의 상태 처리와 분리했습니다.

### HTTP와 WebSocket의 역할 분리

- HTTP: 페이지 및 정적 리소스, 진행자 로그인, 문제 카탈로그 제공
- WebSocket: 참가, 정답 제출, 채팅, 게임 명령 및 실시간 상태 전달

## 실행 방법

Windows PowerShell 환경에서 Java 21 JDK, Node.js 및 npm을 준비합니다.

```powershell
npm ci
$env:HOST_PASSWORD = 'your-host-password'
npm start
```

최초 실행 시 Maven과 필요한 의존성을 다운로드할 수 있어야 합니다. 프런트엔드와 문제 데이터는 Spring Boot 실행 JAR에 포함됩니다.

| 경로 | 설명 |
| --- | --- |
| `http://localhost:3000/player` | 참가자 화면 |
| `http://localhost:3000/host` | 진행자 로그인 |
| `/ws` | WebSocket 연결 |

같은 LAN의 다른 PC에서는 실행 PC의 IPv4 주소를 사용합니다. `PORT`로 포트, `HOST`로 바인딩 주소, `QUESTIONS_PATH`로 외부 문제 파일을 지정할 수 있습니다.

기본 문제 데이터는 [`outputs/questions.json`](outputs/questions.json)에서 관리합니다. 추가 오디오 파일에 관한 안내는 [`frontend/audio/README.md`](frontend/audio/README.md)를 참고하세요.

## 테스트

```powershell
npm test
npm run test:integration
npm run test:frontend
npm run format:check
```

| 테스트 | 검증 범위 |
| --- | --- |
| `npm test` | 문제 데이터 검증, 게임 엔진, 동시 정답 제출 및 중복 처리 |
| `npm run test:integration` | Spring Boot HTTP 및 WebSocket 통합 동작, 송신 큐 |
| `npm run test:frontend` | UI 상태 변경, 카운트다운, 채팅 및 결과 화면 |
| k6 | 약 60명 시나리오 기반 부하 테스트 |

부하 테스트 실행 방법은 [`scripts/load/README.md`](scripts/load/README.md)를 참고하세요.

## 프로젝트 구조

| 경로 | 역할 |
| --- | --- |
| `backend/src/main/java/quiz/` | 게임 엔진, 상태 모델, 명령 및 문제 카탈로그 |
| `backend/src/main/java/quiz/web/` | HTTP, WebSocket 및 세션 처리 |
| `backend/src/test/` | 백엔드 테스트 |
| `frontend/` | 참가자·진행자 화면 및 실시간 통신 클라이언트 |
| `outputs/` | 문제 데이터, 설계 문서 및 구현 계획 |
| `scripts/` | 실행, 테스트 및 부하 테스트 스크립트 |

상세 문서: [백엔드 API](backend/README.md) · [WebSocket 프로토콜](backend/WEBSOCKET.md) · [설계 및 구현 기록](outputs/README.md)

## 운영 범위

이 프로젝트는 교육장의 신뢰된 LAN과 데스크톱 브라우저를 대상으로 개발되었습니다. 서버 상태는 메모리에 저장되므로 재시작하면 초기화됩니다. 외부 공개 운영을 위해서는 인증 강화, HTTPS/WSS 설정, 영속성 및 별도의 부하 검증이 필요합니다.
