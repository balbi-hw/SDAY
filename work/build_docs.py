from docx import Document
from docx.shared import Cm, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn
from pathlib import Path

OUT = Path('outputs'); OUT.mkdir(exist_ok=True)

# 임시 문제 데이터: 카테고리마다 1~5번, 답은 해당 번호 한 글자.
import json
questions = [
    {'id': f'C{category}Q{number}', 'categoryId': f'C{category}',
     'number': number, 'difficulty': number, 'prompt': f'{number}번',
     'acceptedAnswers': [str(number)], 'points': number * 100}
    for category in range(1, 6) for number in range(1, 6)
]
(OUT / 'questions.json').write_text(json.dumps({
    'schemaVersion': 1,
    'categories': [{'id': f'C{i}', 'name': f'카테고리 {i}'} for i in range(1, 6)],
    'questions': questions
}, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

def base(title, intro):
    d=Document(); s=d.sections[0]; s.top_margin=Cm(2); s.bottom_margin=Cm(2); s.left_margin=Cm(2.2); s.right_margin=Cm(2.2)
    styles=d.styles; styles['Normal'].font.name='Malgun Gothic'; styles['Normal'].font.size=Pt(9)
    styles['Normal'].paragraph_format.space_after=Pt(5)
    for st,size,color in [('Title',19,(0,0,0)),('Heading 1',13,(26,55,91)),('Heading 2',10.5,(26,55,91))]:
        x=styles[st]; x.font.name='Malgun Gothic'; x.font.size=Pt(size); x.font.bold=True; x.font.color.rgb=RGBColor(*color)
    d.add_paragraph(title,'Title'); d.add_paragraph(intro)
    return d
def h(d,t): d.add_paragraph(t,'Heading 1')
def sub(d,t): d.add_paragraph(t,'Heading 2')
def p(d,t): d.add_paragraph(t)
def bullets(d,items):
    for x in items: d.add_paragraph(x,'List Bullet')
def table(d,headers,rows):
    t=d.add_table(rows=1, cols=len(headers)); t.style='Light Shading Accent 1'
    for c,v in zip(t.rows[0].cells,headers): c.text=v
    for row in rows:
        cells=t.add_row().cells
        for c,v in zip(cells,row): c.text=str(v)
    d.add_paragraph()

d=base('60인 실시간 퀴즈 배틀 MVP 기획서','진행자 1명과 참가자 약 60명이 한 번의 레크리에이션에서 사용하는 모바일 우선 웹페이지의 범위와 운영 결정을 정한다. 핵심 성공 기준은 문제마다 서버가 최초 정답자 한 명에게만 점수를 주고, 행사 종료 시 보상 대상자를 재현 가능하게 산출하는 것이다. 이 문서는 운영자와 개발자가 동일한 규칙으로 준비·검수·진행하도록 한다.')
h(d,'1 프로젝트 개요')
table(d,['항목','결정'],[['목적','25개 문제를 진행자가 골라 공개하고 선착순 정답으로 점수 경쟁'],['규모','진행자 1명, 참가자 목표 60명, 단일 게임'],['기술 범위','Java 21, Spring Boot 순수 WebSocket, 단일 서버, 메모리 상태, JSON 문제 파일'],['운영 형태','일회성 행사, 진행자 수동 진행, 모바일 브라우저 우선']])
p(d,'MVP에서 회원가입, 일반 공개 채팅, 복수 게임, 실시간 문제 편집, 데이터베이스, Redis, STOMP는 제외한다. 채팅형 입력은 답안 제출 UI를 뜻하며 다른 참가자의 답안은 라운드 종료 전 공개하지 않는다.')
h(d,'2 역할과 게임 규칙')
table(d,['구분','규칙'],[['문제판','카테고리 5개 × 난이도 5개 = 서로 다른 25문제. 사용 완료 문제는 재선택 불가'],['문제 공개','진행자만 선택과 시작 가능. 선택 상태는 참가자에게 문제 본문 없이 표시 가능'],['제한시간','공개 시점부터 서버 기준 30초. 진행자는 조기 종료 가능'],['점수','난이도 1~5에 100·200·300·400·500점'],['제출','참가자당 문제별 최대 3회, 서버 승인 제출 간 최소 1초, 답안 1~100자'],['판정','서버가 부여한 접수 순서 중 첫 유효 정답 한 명. 오답·시간초과는 0점'],['순위','누적 점수 내림차순, 동점은 공동 순위. 보상 경계 동점은 행사 전에 정한 별도 타이브레이커로 결정'],['보상','행사 전 보상 등급별 인원과 상품을 설정; 결과 화면 및 CSV에 대상자 표시']])
p(d,'동점 보상 예시: 1등 1명, 2등 2명, 3등 3명. 실제 인원·상품은 행사 전에 진행자가 입력해 고정한다. 경계 동점이 있으면 기본 25문제 외 별도 문제로 해당자만 재경기하며, 재경기 규칙과 결과는 수동 기록한다. 기본 MVP의 자동 산출은 공동 순위와 경계 동점 표시까지다.')
h(d,'3 사용자 흐름과 화면')
table(d,['화면','필수 요소'],[['참가자 입장','QR 접속, 닉네임, 입장 결과, 재접속 복원 안내'],['참가자 대기·진행','5×5 사용 상태, 현재 문제·카운트다운, 답안 입력과 본인 접수 내역, 내 점수·순위'],['진행자','인증, 참가자 수, 문제판, 선택 문제 미리보기·정답, 시작·조기 종료·최종 종료, 연결·내보내기 상태'],['라운드 결과','정답, 최초 정답자 또는 시간초과, 획득 점수, 현재 순위'],['최종 결과','공동 순위, 보상 등급·경계 동점, CSV 내려받기']])
p(d,'작은 화면에서는 현재 문제와 답안 입력을 최상단에 두고, 점수판·문제판은 접어서 볼 수 있게 한다. 전송 상태와 오류를 텍스트로 알리고 색상만으로 상태를 구별하지 않는다.')
h(d,'4 여섯 단계 개발 로드맵')
steps=[
('1 규칙과 콘텐츠 확정','행사 규칙과 25개 문제를 실행 가능한 데이터로 확정','운영 규칙표, questions.json, 보상 설정표','카테고리·난이도 5×5 검증, 정답·허용 표현 검수, 중복·모호 문항 제거, 보상 경계 정책 확정','25개 조합이 유일하고 정답이 검수되며 진행자가 운영 규칙에 서명'),
('2 게임 엔진 구현','브라우저 없이 직렬 게임 상태와 점수 판정을 완성','GameEngine, 명령·상태 모델, 단위 테스트','BlockingQueue 단일 소비자, 상태 머신, 선택·시작·제출·종료·타임아웃, 정규화·중복 방지, 랭킹','동시 정답 60건에서 승자 1명·점수 1회, 금지 전이와 기한 초과 거절'),
('3 순수 WebSocket 연결','브라우저 명령과 엔진을 안전하게 연결','/ws 엔드포인트, JSON 이벤트 계약, 세션 관리','진행자 인증, 참가·재접속 토큰, 이벤트 검증·큐 등록, 비동기 송신·스냅샷','60개 연결과 새로고침 복원, 권한 오류·중복 요청 처리'),
('4 모바일 우선 화면','진행자와 참가자가 실제 게임을 진행','참가자·진행자 웹 UI, 반응형 스타일','입장, 5×5 문제판, 진행 제어, 타이머, 답안 접수, 결과·순위, 연결 상태','휴대폰에서 핵심 조작 가능, 25문제 수동 진행 완주'),
('5 안정성 및 복구','행사 중 끊김과 프로세스 재시작에 대응','체크포인트, CSV, 운영 로그, 복구 가이드','라운드 종료 시 원자적 저장, 시작 시 복원, 중단 라운드 폐기·재선택, 종료 결과 CSV','재시작 뒤 마지막 확정 결과 복구, CSV 점수 합계 일치'),
('6 통합 검증 및 행사 준비','60명 규모에서 운영 가능한지 확인','시험 결과표, 배포·리허설 체크리스트','동시성·경계 시각·재접속·느린 클라이언트 시험, HTTPS/WSS 배포, 운영 리허설','인수 기준 모두 통과, 진행자 대체 절차와 파일 백업 확인')]
for a,b,c,e,f in steps:
    sub(d,a); p(d,'목표: '+b); p(d,'산출물: '+c); p(d,'구현 작업: '+e); p(d,'완료 조건: '+f)
h(d,'5 작업 순서와 예상 투입')
p(d,'1단계 이후 2단계 엔진의 동시성 시험을 통과시킨 뒤 WebSocket과 화면을 연결한다. 5단계 복구 기능을 완성한 후 6단계 리허설을 수행한다. 개발 예상 25~40시간은 학습과 디버깅을 포함한 초기 추정이며, 문제 제작·검수, 배포 환경 준비와 디자인 수정은 별도다.')
h(d,'6 인수 기준')
bullets(d,['25개 문제를 중복 없이 진행자가 임의 순서로 선택하고 모두 완료할 수 있다.','60명 동시 접속·제출에서 정답자와 점수 지급은 문제당 정확히 한 번이다.','답안 마감, 제출 제한, 재접속, 진행자 권한, 중복 명령이 명세대로 동작한다.','최종 공동 순위와 보상 대상·경계 동점이 화면과 CSV에서 동일하다.','서버 재시작 후 마지막 완료 라운드까지의 점수와 문제 사용 상태를 복원한다.'])
h(d,'7 리스크와 운영 대응')
table(d,['리스크','대응'],[['네트워크 지연에 따른 체감 공정성','서버 접수 순서를 공식 규칙으로 사전 공지; 동일 행사 Wi-Fi 권장'],['문항 정답의 모호성','허용 답안 목록 사전 검수; 진행 중 정답 수정 금지'],['단일 서버 장애','라운드별 체크포인트와 CSV 백업; 재시작 후 스냅샷 확인'],['진행자 세션 분실','비밀 암호를 별도 보관하고 새 세션 인증; 기존 세션 폐기'],['보상 경계 동점','공동 순위 표시 후 별도 타이브레이커 운영'],['느린 접속자와 도배','송신 버퍼 제한, 입력 길이·빈도 제한, 큐 상한과 오류 알림']])
d.save(OUT/'quiz_mvp_plan_ko.docx')

d=base('60인 실시간 퀴즈 배틀 상세 기능 기술 명세서','이 문서는 개발자가 단일 서버에서 25문제 퀴즈를 구현하고 시험할 수 있도록 데이터 모델, 상태 전이, 순수 WebSocket 프로토콜, 판정·복구·오류 처리를 고정한다. 진행자 한 명의 명령과 참가자 약 60명의 제출은 하나의 GameEngine 명령 큐에서 순서대로 처리한다.')
h(d,'1 시스템 구성과 책임')
table(d,['구성','책임'],[['Spring Boot 3.x Java 21','정적 웹 자산, /ws WebSocket 핸들러, 인증·세션'],['GameEngine 단일 워커','명령 직렬 처리, 상태 전이, 판정, 점수·순위'],['BlockingQueue<GameCommand>','모든 게임 변경 명령의 단일 진입로; 유계 용량 4096'],['QuestionRepository','시작 시 questions.json 로드·25개 조합 검증'],['SnapshotWriter','라운드 확정 직후 체크포인트 원자적 교체'],['OutboundDispatcher','세션별 순서 보장 송신, 느린 연결 격리']])
p(d,'WebSocket 핸들러는 JSON 구조·크기·인증을 확인하고 GameCommand를 큐에 넣는다. 점수나 게임 상태를 직접 수정하지 않는다. 워커는 상태 변경 후 불변 이벤트 데이터를 송신 큐에 넘긴다. WebSocket 송신 실패는 게임 판정 롤백을 일으키지 않는다.')
h(d,'2 데이터 구조')
table(d,['모델','필드와 제약'],[['Question','id, categoryId, difficulty(1~5), prompt, acceptedAnswers[], explanation?; 조합마다 정확히 1개'],['Player','playerId(UUID), nickname(2~20자), tokenHash, score, joinedAt, connected, wins[]'],['GameState','gameId, phase, selectedQuestionId?, roundId(증가), startedAt?, deadlineAt?, winnerPlayerId?, usedQuestionIds, version'],['Submission','playerId, roundId, requestId(UUID), answer, receivedSeq, receivedAt; 원문은 공개 이벤트에서 제외'],['RewardPolicy','tier, slots, label; 행사 시작 전 확정'],['Checkpoint','schemaVersion, gameId, phase, version, usedQuestionIds, players, roundResults, rewardPolicy, savedAt']])
p(d,'questions.json 예: {"id":"Q01","categoryId":"IT","difficulty":1,"prompt":"...","acceptedAnswers":["경쟁 상태","race condition"]}. 카테고리는 5개로 고정하고 난이도별 한 문제씩 존재해야 한다. 정답 비교는 Unicode NFKC, 양끝 공백 제거, 내부 연속 공백 1개화, 영문 소문자화를 적용한다. 어순 변경·부분 일치는 허용하지 않으며 동의어는 acceptedAnswers에 명시한다.')
h(d,'3 상태 머신')
table(d,['현재 상태','명령','다음 상태·효과'],[['LOBBY','SELECT_QUESTION','READY; 미사용 문제 선택'],['READY','START_QUESTION','OPEN; roundId 증가, 서버 시각 30초 마감'],['OPEN','SUBMIT_ANSWER 정답','CLOSED; 최초 승자 1명 확정, 점수 1회 지급'],['OPEN','TIMEOUT 또는 END_ROUND','CLOSED; 승자 없음'],['CLOSED','SELECT_QUESTION','READY; 새 미사용 문제 선택'],['LOBBY·READY·CLOSED','FINISH_GAME','FINISHED; 최종 순위·보상 산출']])
p(d,'FINISHED는 읽기 전용이다. OPEN 중 SELECT_QUESTION·START_QUESTION·FINISH_GAME은 거절한다. READY에서 다른 미사용 문제로 선택 변경은 허용하되 기존 선택은 사용 처리하지 않는다. 사용 처리는 START_QUESTION 시점에 한다. CLOSED 이후 같은 라운드를 다시 열지 않는다.')
h(d,'4 선착순과 타임아웃 알고리즘')
bullets(d,['WebSocket 수신 검증을 마친 즉시 서버의 단조 증가 receivedSeq와 receivedAt을 부여하고 유계 큐에 등록한다. 공식 선착순은 이 접수 순서다. 동일 시각이면 receivedSeq가 결정한다.','워커는 제출 명령을 큐 순서로 소비한다. 현재 roundId·OPEN·마감 전 접수 시각·제출 횟수·1초 간격·requestId 중복 여부를 검사한다. 조건을 통과한 첫 정답만 승자 확정과 점수 지급을 한 트랜잭션처럼 처리한다.','타임아웃 예약 작업은 TIMEOUT 명령을 같은 큐에 넣는다. 큐에서 TIMEOUT보다 앞선 제출은 처리 시각과 관계없이 접수 시각으로 유효성을 판정한다. 마감과 같은 시각의 제출은 무효다. 서버 wall clock 변경의 영향을 줄이도록 내부 마감은 monotonic clock을 쓰고 공개용 deadlineAt은 UTC 시각으로 별도 제공한다.','큐 등록 실패 시 SERVER_BUSY를 반환하고 접수로 인정하지 않는다. 중복 requestId는 원래 결과를 재전송한다. 라운드 종료 후 도착한 제출은 ROUND_CLOSED로 거절한다.'])
p(d,'공정성 범위: 각 WebSocket 연결의 실제 네트워크 지연은 다르다. 공식 순위는 사용자의 버튼 시각이 아니라 서버 접수 순서다. 큐에 먼저 들어온 제출도 마감 시각 이후 워커가 처리하게 될 수 있으므로 receivedAt으로 기한을 판정하고, 타임아웃 명령은 앞선 유효 제출을 먼저 처리하도록 큐 순서를 보존한다.')
h(d,'5 WebSocket 프로토콜')
p(d,'엔드포인트 /ws, TLS 배포 시 wss://. 모든 프레임은 UTF-8 JSON, 최대 4 KB. 공통 필드: type, requestId, gameId?, roundId?, payload. 서버 이벤트는 eventId, stateVersion, serverTime(ISO 8601 UTC)를 포함한다. 클라이언트는 eventId 중복을 무시하고 stateVersion 역행 시 STATE_SNAPSHOT을 요청한다. 텍스트 답안 최대 100자, 닉네임 최대 20자.')
table(d,['방향·이벤트','payload / 응답'],[['C→S JOIN','nickname; S→C JOINED(playerId, reconnectToken, snapshot)'],['C→S RECONNECT','playerId, reconnectToken; S→C STATE_SNAPSHOT'],['C→S HOST_AUTH','password; S→C HOST_AUTHENTICATED(hostSessionId)'],['H→S SELECT_QUESTION','questionId; S→ALL QUESTION_SELECTED(questionId, categoryId, difficulty)'],['H→S START_QUESTION','questionId; S→ALL QUESTION_STARTED(roundId, prompt, deadlineAt, points)'],['P→S SUBMIT_ANSWER','roundId, requestId, answer; S→P ANSWER_RECEIVED(status, attemptNo)'],['H→S END_ROUND','roundId; S→ALL ROUND_ENDED(reason, answer, winner, points)'],['H→S FINISH_GAME','S→ALL GAME_FINISHED(rankings, rewards, ties)'],['C→S GET_STATE','S→C STATE_SNAPSHOT; 현재 상태·내 제출·점수 포함'],['S→ALL SCOREBOARD_UPDATED','rankings, stateVersion; 참가자 식별 최소화']])
p(d,'예: {"type":"SUBMIT_ANSWER","requestId":"d61f...","roundId":12,"payload":{"answer":"경쟁 상태"}}. 서버는 클라이언트가 보낸 점수·시각·정답 여부를 무시한다. ANSWER_RECEIVED는 판정 성공 표시가 아니라 접수 또는 거절 사유다. 정답 여부와 승자는 ROUND_ENDED에서 공개한다.')
h(d,'6 인증과 재접속')
bullets(d,['진행자 비밀번호는 환경변수로 주입하고 서버에는 해시로 비교한다. 인증 성공 후 해당 WebSocket 세션에만 HOST 권한을 부여한다. 재인증 시 이전 진행자 세션을 폐기해 1명만 유지한다.','참가자 토큰은 128비트 이상 난수로 발급하고 서버에는 해시를 저장한다. 브라우저 sessionStorage에 playerId와 토큰을 보관한다. 재접속 시 이전 WebSocket을 끊고 새 연결에 기존 플레이어를 연결한다.','닉네임은 게임 내 중복 불가, 공백·제어문자·HTML을 제한한다. 화면 출력은 텍스트로 이스케이프한다. 토큰 분실 시 새 참가자로 입장하며 이전 점수와 합치지 않는다.','재접속 직후 STATE_SNAPSHOT에 phase, 문제판, 현재 문제, deadlineAt, 내 점수·제출 횟수, 최근 결과, 순위를 포함한다. 열린 라운드의 답안은 재접속 후에도 기존 횟수·간격 제한을 유지한다.'])
h(d,'7 저장과 내보내기')
p(d,'라운드 종료와 최종 종료 시 워커가 version을 증가시키고 불변 체크포인트를 생성한다. 임시 파일에 UTF-8 JSON을 쓰고 flush·fsync 후 같은 파일시스템에서 원자적 이름 교체를 수행한다. 파일에는 토큰 원문을 저장하지 않는다. 체크포인트 실패 시 진행자 화면에 경고하고 다음 라운드 시작을 막는다. 복구 후 CLOSED 상태까지만 확정하며 재시작 당시 OPEN이던 라운드는 무효 처리하고 진행자가 새 문제를 선택한다. 이미 사용 처리된 미확정 문제는 재선택 가능하도록 되돌린다.')
p(d,'CSV는 UTF-8 BOM으로 내보내며 gameId, rank, playerId, nickname, score, wins, rewardTier, tieAtBoundary를 포함한다. 닉네임의 수식 시작 문자(=,+,-,@)는 CSV 내보내기 시 앞에 작은따옴표를 붙이고 RFC 4180 인용 규칙을 적용한다. 점수와 승리 이력의 합계를 검사한다.')
h(d,'8 오류 처리')
table(d,['코드','조건·클라이언트 처리'],[['BAD_REQUEST','JSON 오류·필드 누락·크기 초과; 수정 안내'],['UNAUTHORIZED','진행자 권한 없음; 인증 화면 이동'],['INVALID_STATE','현재 phase에서 허용되지 않는 명령; 스냅샷 갱신'],['QUESTION_USED','이미 시작한 문제; 문제판 갱신'],['ROUND_MISMATCH','이전 roundId; 입력 유지하지 않고 현재 라운드 표시'],['RATE_LIMITED','1초 미만 또는 3회 초과; 남은 횟수 표시'],['ROUND_CLOSED','마감·승자 확정; 제출 중지'],['SERVER_BUSY','큐 포화; 자동 재시도 금지, 사용자 재시도 안내'],['CHECKPOINT_FAILED','진행자에게 경고, 다음 시작 차단'],['INTERNAL_ERROR','상세 정보 미노출, requestId와 서버 로그 연계']])
p(d,'예상 가능한 도메인 오류는 WebSocket 연결을 유지한다. 반복적인 비정상 프레임·인증 실패는 연결을 닫고 서버 로그에 남긴다. 모든 오류 응답은 requestId, code, message, serverTime을 포함한다.')
h(d,'9 시험 시나리오와 인수 기준')
table(d,['시나리오','기대 결과'],[['60명이 같은 답을 동시 제출','CountDownLatch·ExecutorService에서 정확히 한 승자, 총 지급 점수 1회분'],['같은 requestId 재전송','원래 ACK 재전송, 제출 횟수·점수 불변'],['마감 직전·정각·직후','직전 접수만 유효; 정각·직후 거절'],['1초 간격·3회 제한','경계 전 거절, 4번째 거절, 재접속 후에도 유지'],['진행자 중복 시작·비인가 명령','라운드 1회 시작, 비인가 명령 거절'],['중간 새로고침·네트워크 전환','동일 playerId·점수·제출 상태 복원'],['느린 클라이언트·송신 실패','다른 세션 판정과 결과 발행 지속'],['체크포인트 직후 재시작','마지막 완료 라운드 점수·사용 문제·순위 일치'],['25문제 완주·CSV','공동 순위·보상 경계 표시와 CSV 합계 일치']])
p(d,'성능 인수 목표는 한 서버에서 동시 WebSocket 61개를 유지하고 60개 동시 제출 명령을 오류 없이 처리하는 것이다. 판정·브로드캐스트 완료 시간은 배포 환경에서 측정해 기록한다. 수치 목표를 사전에 임의 보증하지 않고 행사 네트워크에서 리허설로 확인한다.')
h(d,'10 구현 작업 순서')
p(d,'1 규칙·문제 JSON 검증 → 2 순수 GameEngine와 동시성 시험 → 3 WebSocket 핸들러·인증·재접속 → 4 모바일 화면과 진행자 화면 → 5 체크포인트·CSV·장애 복구 → 6 통합 부하 시험·HTTPS/WSS 배포·리허설. 각 단계의 산출물과 완료 조건은 기획서의 로드맵을 따른다.')
h(d,'11 배포와 운영 체크리스트')
bullets(d,['행사 전: 25문제·허용 답안·보상 인원 검수, 진행자 비밀번호와 TLS 준비, 60명 접속 리허설, CSV 저장 경로와 디스크 여유 확인.','진행 중: 참가자 수·연결 상태 확인, 문제 공개 전 미리보기, 라운드 종료 후 체크포인트 성공 표시 확인, 경계 동점 발생 시 별도 재경기 기록.','장애 시: 서버 재시작 후 복구 version·점수 확인, 중단된 라운드 무효 안내, 새 문제 선택. 체크포인트 오류가 지속되면 진행을 멈추고 현재 점수 CSV를 보관.','종료 후: 최종 순위 CSV 다운로드, 보상 수령자 확인, 참가자 토큰과 진행자 비밀번호 폐기.'])
d.save(OUT/'quiz_functional_technical_spec_ko.docx')

# 확정된 운영 규칙을 두 문서에 반영한다.
replacements = {
    '카테고리 5개 × 난이도 5개': '카테고리 5개 × 번호 1~5',
    '카테고리·난이도 5×5': '카테고리·번호 5×5',
    '난이도 1~5에 100·200·300·400·500점': '문제 번호 × 100점(1번 100점~5번 500점)',
    '공개 시점부터 서버 기준 30초. 진행자는 조기 종료 가능': '제한시간 없음. 진행자가 수동 종료 가능',
    '제한시간': '시간 제한',
    '오답·시간초과는 0점': '오답·진행자 수동 종료는 0점',
    '현재 문제·카운트다운': '현재 문제',
    '정답, 최초 정답자 또는 시간초과': '정답, 최초 정답자 또는 진행자 종료',
    '선택·시작·제출·종료·타임아웃': '선택·시작·제출·진행자 종료',
    '금지 전이와 기한 초과 거절': '금지 전이와 종료 후 제출 거절',
    'deadlineAt?, ': '',
    'difficulty(1~5)': 'number(1~5), difficulty(1~5)',
    'questions.json 예: {"id":"Q01","categoryId":"IT","difficulty":1,"prompt":"...","acceptedAnswers":["경쟁 상태","race condition"]}': 'questions.json 예: {"id":"C1Q1","categoryId":"C1","number":1,"difficulty":1,"prompt":"1번","acceptedAnswers":["1"],"points":100}',
    '카테고리는 5개로 고정하고 난이도별 한 문제씩 존재해야 한다.': '카테고리는 임시로 카테고리 1~5이며, 카테고리마다 번호 1~5가 정확히 하나씩 존재해야 한다. 현재는 카테고리별 같은 번호의 문제·답이 동일하다.',
    'OPEN; roundId 증가, 서버 시각 30초 마감': 'OPEN; roundId 증가, 시간 제한 없이 답안 접수',
    'TIMEOUT 또는 END_ROUND': 'END_ROUND',
    '선착순과 타임아웃 알고리즘': '선착순 판정 알고리즘',
    '현재 roundId·OPEN·마감 전 접수 시각·제출 횟수': '현재 roundId·OPEN·제출 횟수',
    '타임아웃 예약 작업은 TIMEOUT 명령을 같은 큐에 넣는다. 큐에서 TIMEOUT보다 앞선 제출은 처리 시각과 관계없이 접수 시각으로 유효성을 판정한다. 마감과 같은 시각의 제출은 무효다. 서버 wall clock 변경의 영향을 줄이도록 내부 마감은 monotonic clock을 쓰고 공개용 deadlineAt은 UTC 시각으로 별도 제공한다.': '시간 제한과 자동 TIMEOUT 명령은 없다. 진행자가 END_ROUND를 보내면 같은 큐에서 앞서 접수된 제출을 처리한 다음 라운드를 닫는다.',
    '큐에 먼저 들어온 제출도 마감 시각 이후 워커가 처리하게 될 수 있으므로 receivedAt으로 기한을 판정하고, 타임아웃 명령은 앞선 유효 제출을 먼저 처리하도록 큐 순서를 보존한다.': '진행자 종료 명령보다 먼저 큐에 등록된 제출은 처리하고, 이후 등록된 제출은 거절한다.',
    'prompt, deadlineAt, points': 'prompt, points',
    '현재 문제, deadlineAt, 내 점수': '현재 문제, 내 점수',
    '마감·승자 확정': '진행자 종료·승자 확정',
    '마감 직전·정각·직후': '진행자 종료 직전·직후',
    '직전 접수만 유효; 정각·직후 거절': '종료 명령보다 먼저 등록된 제출만 판정; 이후 거절',
}
for filename in ['quiz_mvp_plan_ko.docx', 'quiz_functional_technical_spec_ko.docx']:
    file = OUT / filename
    revised = Document(file)
    paragraphs = list(revised.paragraphs)
    for tbl in revised.tables:
        for row in tbl.rows:
            for cell in row.cells:
                paragraphs.extend(cell.paragraphs)
    for para in paragraphs:
        original = para.text
        changed = original
        for old, new in replacements.items():
            changed = changed.replace(old, new)
        if changed != original:
            para.text = changed
    revised.save(file)
