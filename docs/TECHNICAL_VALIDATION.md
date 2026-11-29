# Amatta 기술 검증 기록

2026-11-28 KST · Windows 네이티브 · Codex CLI `0.172.0` · Codex Hook 어댑터 `0.1.0`

**응답 종료 신호와 명령 승인 요청에 대한 1단계 진입 최소 기준을 충족했다.** 같은 Windows 프로젝트에서 실제 Codex 세션 두 개를 원천 세션 ID로 구분했고, 기존 수집기가 네 턴에서 Hook 14건을 받았다. 짧은 응답과 일반 질문 뒤의 `Stop`, 명령 승인 카드 한 건에 대응하는 `PermissionRequest`, Plan 선택형 질문 답변 전후의 도구 호출을 확인했다. 현재 Hook 어댑터에서 승인·입력 요청의 ID별 대기와 해소 판정은 미지원이다.

1단계에서 기존 기록을 상태 저장소에 재생한 결과와 합성 검증은 [1단계 검증](#1단계-수집기와-상태-관리)에 정리했다.

## 0단계 실행 환경

| 항목 | 이 작업에서 관측한 값 |
| --- | --- |
| 착수 상태 | `AGENTS.md`와 `PROJECT_PLAN.md`만 존재. Git 저장소, 패키지 설정, 기존 앱 코드 없음 |
| 운영체제 | Windows 네이티브 x64, NT 10.0.26300.10075, 26H2, Core 에디션 |
| 셸·터미널 | Windows PowerShell Desktop 5.1.26100.10068, `%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe`. 자동화 셸은 `ConsoleHost`, 기본 실행은 입출력 리디렉션. TUI 실험은 PTY에서 실행. `TERM=dumb`, `WT_SESSION`·`TERM_PROGRAM` 미설정. 사용자가 평소 쓰는 터미널 앱은 미확인 |
| CLI·Node | 현재 셸에서 `codex`를 이름으로 찾지 못했다. `%LOCALAPPDATA%\Programs\OpenAI\Codex\bin\codex.exe`로 `--version`, `--help` 실행 성공. `features list`의 `hooks`는 `stable true`. Node.js v24.7.0, 외부 패키지 없음 |
| 최초 실험의 설정 | `CODEX_HOME` 미설정. `%USERPROFILE%\.codex\config.toml`이 있고 기존 `notify` 할당 1건을 확인했다. 사용자 `hooks.json`과 프로젝트 `.codex/{config.toml,hooks.json}`은 없었다. 검사한 상위 디렉터리와 시스템 경로에서도 파일을 찾지 못했다. 플러그인·원격 관리 전체의 설정 여부는 미확인 |
| 인증·신뢰 | 최초 실험에서 독립 CLI의 `login status`는 `Not logged in`이었고 격리한 CLI 홈에는 미신뢰 사용자 Hook을 설치했다. 재개 실험에서는 실제 Windows 사용자 계정의 ChatGPT 로그인과 임시 저장소 `project-a`의 프로젝트 Hook 8종 신뢰를 확인했다. |

## 실제 CLI에서 관측한 결과

### 최초 실험 — 로그인·Hook 신뢰 전

| 실험 | 결과와 한계 |
| --- | --- |
| CLI 표준 출력 | `exec --ephemeral --skip-git-repo-check --json -s read-only`로 도구가 필요 없는 한 줄 응답을 요청했다. `thread.started`에 `thread_id`가 있었고 `turn.started` 이후 연결 오류와 재시도가 이어졌다. 정상 응답 종료를 관측하기 전에 실험을 중단했다. |
| 독립 프로세스 동시 시작 | 빈 작업 디렉터리 A·A·B·C에서 같은 옵션과 격리한 CLI 홈을 사용해 네 프로세스를 병렬 실행했다. `thread.started` 직후 각각 중단했다. 네 ID가 모두 달랐고 A의 세션 두 개도 달랐다. CLI 표준 출력과 Hook의 세션 ID 대응은 미검증이다. |
| Hook 설정 로드 | 설치본의 `app-server --listen stdio://`에 `initialize` 후 `hooks/list`를 호출했다. 격리한 홈의 생성 파일에서 8개 모두 `source=user`, `enabled=true`, `trustStatus=untrusted`였다. 해당 항목의 설정 오류·경고는 0건이었다. |
| 프로젝트 신뢰 전의 검색 | 별도 빈 CLI 홈과 새 Git 저장소에서 프로젝트 `.codex/hooks.json`에 같은 8종을 등록했다. 프로젝트를 신뢰하기 전 `hooks/list` 결과는 0개, 오류·경고도 0건이었다. |
| Hook 실수신 | 사용자 범위 Hook 8개가 로드된 격리 홈에서 `live` 수집기를 켜고 새 `exec` 프로세스에 입력했다. 15초 동안 CLI 표준 출력에 `thread.started`, `turn.started`, `error` 등이 나왔고 수집기에는 이벤트가 한 줄도 없었다. |

실제 다중 세션 예제에는 원천 `type`과 가명 처리한 `thread_id`만 남겼다. 바깥의 `run`과 `projectAlias`는 실험자가 붙인 실행 번호와 경로 구분이다. 이 예제의 채널은 `exec --json`이다. [실측 예제 4건](../tests/fixtures/observed-exec-starts.jsonl)

### 실환경 검증 재개 기록

| 시각 (2026-11-28 KST) | 관측 |
| --- | --- |
| 15:57 | 격리된 Windows PowerShell 5.1에서 기본 CLI 홈(`CODEX_HOME` 미설정)으로 `codex.exe --version`은 `codex-cli 0.172.0`, `login status`는 `Not logged in`(종료 코드 1)이었다. |
| 16:01 | 사용자 로그인 후 격리 셸은 여전히 `Not logged in`을 반환했다. 같은 `codex.exe`를 실제 Windows 사용자 환경에서 실행한 결과는 `Logged in using ChatGPT`(종료 코드 0)였다. |
| 16:02–16:03 | 임시 Git 저장소 `Amatta-phase0-2065ec2c\project-a`에 기존 생성기로 프로젝트 Hook 8종을 만들었다. 같은 Windows 사용자 환경에서 기존 수집기의 `127.0.0.1, live` 준비 메시지와 검토용 PowerShell의 `codex.exe` 실행을 확인했다. 16:03 KST 기준 수집기 출력은 0바이트였다. |

사용자가 검토한 뒤 `hooks/list`에서 프로젝트 Hook 8개 모두 `trusted`, `enabled=true`였고 설정 오류와 경고는 각각 0건이었다. 프로젝트 설정과 실행 명령의 경로가 실험용 구성과 일치했다. 같은 저장소에서 `-s read-only -a on-request`로 새 CLI 세션을 열고 기존 수집기와 전달기를 사용했다. 이번 재개 실험에서는 합성 검증을 반복하지 않았다.

#### 세션 A의 터미널과 수집 이벤트 대조

아래 시각은 2026-11-28 수집기의 `receivedAt`을 KST로 변환한 값이다. 세션 A, 턴 1~3, 호출 Q는 문서용 가명이다. 세 턴의 `nativeSessionId`는 같고 `nativeTurnId`는 각각 다르다. 호출 Q의 시작과 종료는 같은 턴에서 같은 `toolUseId`를 가졌다.

| 실험 | 실제 터미널에서 보인 동작 | 수집기가 받은 이벤트와 시각 (KST) |
| --- | --- | --- |
| 세션 시작·짧은 응답 (턴 1) | 새 세션이 `AMATTA-READY`로 답한 뒤 `Worked for 6s`를 표시했다. 이어 같은 세션에서 턴 2의 지시를 제출했다. | 16:10:01.632 `SessionStart`(`startup`) → 16:10:02.543 `UserPromptSubmit` → 16:10:05.569 `Stop` |
| 일반 질문으로 응답 종료 (턴 2) | `Blue or green?`이 최종 응답으로 표시됐고, `Worked for 3s`와 다음 입력창이 나타났다. 선택 화면은 열리지 않았다. | 16:11:08.866 `UserPromptSubmit` → 16:11:11.567 `Stop`. 이 턴에는 도구 호출 기록이 없었다. |
| 구조화된 질문·답변 대기 (턴 3) | `/plan`에서 `Question 1/1 (1 unanswered)`와 선택지 `Amber`·`Teal`이 표시됐다. | 16:16:19.670 `UserPromptSubmit` → 16:16:24.239 `PreToolUse`(`request_user_input`, 호출 Q). 답변을 제출하기 직전까지 호출 Q에 수신된 이벤트는 이 한 건이었다. |
| 답변 제출·응답 종료 (같은 턴 3) | `Teal`을 선택·제출하자 `Questions 1/1 answered`와 `answer: Teal`이 표시됐다. 이어 최종 응답 `Teal`, `Worked for 5m 56s`, 다음 입력창을 확인했다. | 16:22:12.004 `PostToolUse`(`request_user_input`, 호출 Q) → 16:22:14.888 `Stop`. 선택값이나 입력 요청 ID별 해소 이벤트는 수집되지 않았다. |

세 턴의 `Stop`은 모두 `kind=stop-signal`, `stopHookActive=false`였다. 화면에서 응답 종료와 답변 제출을 각각 확인했으며, Hook에서 확인할 수 있는 범위는 턴의 종료 신호와 도구 호출의 시작·종료까지다. 현재 어댑터에는 질문의 표시·취소·답변을 구분하는 필드가 없다.

#### 세션 B의 명령 승인 요청

같은 `project-a`에 별도 PowerShell 창을 열어 `-s read-only -a on-request`로 빈 파일 `amatta-approval-once.txt` 한 개의 생성을 요청했다. 두 세션의 `projectRef`는 같고 `nativeSessionId`는 달랐다. 세션 B의 같은 턴에서 16:23:55.988 `UserPromptSubmit`, 16:24:00.393 `PreToolUse`, 16:24:01.366 `PermissionRequest`를 차례로 수신했다. 도구명은 두 이벤트 모두 `Bash`였으며, `PermissionRequest`에는 요청 ID와 `toolUseId`가 없었다. 세션 B의 `SessionStart` 수신 기록은 없었다.

| 관측 지점 | 터미널·파일시스템에서 확인한 사실 | 수집기 기록 (KST) |
| --- | --- | --- |
| 선택 전 | 16:24:27에 테스트 파일이 없었다. 사용자는 같은 검증 창에서 승인 카드의 두 번째 항목을 선택했다고 보고했다. | 선택 전 마지막 행은 16:24:01.366 `PermissionRequest`였다. |
| 선택 후 | 사용자는 작업이 완료됐다고 보고했다. `project-a`에서 파일 생성 시각 **16:24:53.961**, 크기 **0바이트**를 확인했다. | 16:24:54.908 `PostToolUse` → 16:25:00.534 `Stop`. `PostToolUse`의 `toolUseId`는 앞선 `PreToolUse`와 같았다. |

승인 카드의 정확한 선택 문구는 확인하지 못했다. 사용자 `%USERPROFILE%\.codex\rules\default.rules`에서 `New-Item -ItemType File -Path amatta-approval-once.txt` 다섯 토큰을 접두사로 하는 `allow` 규칙 한 건을 확인했다. 규칙 파일의 수정 시각은 16:24:53.047 KST였고, 이 규칙에는 작업 디렉터리 제한이 없다. 선택 전 규칙 파일과의 차이는 미확인이다. 검증 과정에서 이 규칙을 편집하지 않았다.

이 사례의 승인 후 실행은 사용자 보고, 테스트 파일의 생성, 도구 호출 종료를 대조해 확인했다. 수집기에는 선택 항목, 허용 범위, 승인 결정, 요청 ID별 해소 이벤트가 없었다.

검증 종료 시 세션 A에서 `/exit`를 입력하자 CLI가 연결 해제(`Disconnected from this task`)를 표시했다. 수집기를 종료할 때까지 `SessionEnd`는 없었다. 최종 기록은 세션 A 9건, 세션 B 5건이었다. 전용 수집기와 루프백 리스너의 종료, 이번 연결 파일의 삭제를 확인했다.

### 공식 규격과 설치본 대조

설치본의 `app-server generate-json-schema --experimental --out <디렉터리>`로 스키마를 생성했다. `HooksListResponse`에 기획서의 8종이 있고 `ServerRequest`에는 명령·파일 변경·추가 권한 승인, `item/tool/requestUserInput`, `mcpServer/elicitation/request`가 있다. `ServerRequestResolvedNotification`에는 `threadId`와 `requestId`가 필요하다. 이번 실험에서 이 요청들의 실시간 통지는 관측하지 못했다. [공식 Hook 규격](https://learn.chatgpt.com/docs/hooks) · [App Server 요청과 알림](https://learn.chatgpt.com/docs/app-server)

공식 규격에서 `Stop`은 다른 Hook의 후속 실행으로 이어질 수 있고, `PermissionRequest`는 승인 결정 전에 발생한다. 두 이벤트 모두 `0.172.0` 소스에서 빈 stdout과 종료 코드 0을 처리한다. 전달기는 이 반환 형식을 사용한다. [Stop 처리](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/hooks/src/events/stop.rs) · [PermissionRequest 처리](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/hooks/src/events/permission_request.rs)

## Amatta Hook 지원표

아래 평가는 `codex / 0.172.0 / 어댑터 0.1.0 / hook / Windows PowerShell` 조합에 적용한다. **미검증**은 이 환경에서 실수신 근거가 더 필요한 기능이다. **미지원**은 현재 어댑터가 해당 판정을 제공하지 않는 기능이다.

| 기능 | 상태 | 확보한 근거와 남은 조건 |
| --- | --- | --- |
| 세션 등록·다중 세션·재개·종료 | 일부 지원 | 같은 경로의 세션 A·B는 원천 세션 ID가 달랐다. `SessionStart`는 A에서만 수신했다. 세 프로젝트 동시 Hook 수집, 재개·정상 종료·강제 종료 비교는 미검증 |
| 입력 제출·도구 활동·중단 | 일부 지원 | 세 턴의 `UserPromptSubmit`과 Plan 모드에서 동일 도구 호출의 `PreToolUse`·`PostToolUse`를 실수신했다. 실제 중단과 `Interrupt` 대응은 미검증 |
| 응답 종료 신호 | 지원 | 이 구성에서 터미널 응답 세 건과 각 턴의 `Stop`을 대조했다. 다른 Hook이 작업을 계속시키는 경우는 미검증 |
| 응답 종료 확정·성공 | 미지원 | 종료 신호, 무응답 시간, 개별 명령 종료로 턴 성공이나 다음 입력 가능 여부를 판정하지 않는다 |
| 승인 요청 발생 | 일부 지원 | 세션 B의 파일 생성 **명령** 한 건에서 사용자가 확인한 승인 카드와 `PermissionRequest`(`approval-signal`)를 대조했다. 거절, 파일 패치 승인, 별도 추가 권한 요청은 미검증 |
| 승인 대기·해소 | 미지원 | 현재 어댑터에는 승인 결정 또는 요청 ID에 대응한 해소 이벤트가 없다. 같은 턴의 `PostToolUse`만으로 승인·거절을 판정할 수 없다 |
| 구조화된 입력 요청·답변 후 해소 | 미지원 | 선택 카드 표시와 답변 제출을 TUI에서 재현했다. Hook에는 `request_user_input`의 호출 시작·종료만 있었고, 요청 ID·대기·해소를 나타내는 전용 이벤트가 없었다. App Server의 요청·해소는 별도 채널 후보 |
| 일반 질문·하위 작업 | 미지원 | 질문 문장으로 끝난 실제 턴 2에서는 `Stop`을 받았다. 어댑터는 문장을 분석하지 않는다. 부모와 원천 세션 ID를 공유하는 하위 작업을 부모 완료로 집계하지 않으며, 실제 서브에이전트 세션은 미검증 |

## 합성 입력으로 검증한 전달 경로

프로젝트 루트에서 다음 명령으로 재현한다. 검증기가 임시 연결 파일로 수집기를 시작하고 전달기를 자식 프로세스로 실행한다. Codex 로그인이나 Hook 설정은 필요 없다.

```powershell
node .\scripts\codex\verify.mjs
```

- **Hook 8종, 11건, 세션 3개.** 두 세션이 같은 경로를 쓰고 다른 한 세션은 별도 경로를 쓴다. `toolId`, `channel`, 원천 세션·턴·도구 호출 ID가 보존됐다. 질문으로 끝나는 응답은 종료 신호로, `request_user_input`의 도구 호출 예제는 도구 활동으로만 기록됐다. 프롬프트, 명령, 응답 전문, 원래 작업 경로는 출력에 없었다. [합성 입력](../tests/fixtures/synthetic-hooks.jsonl)
- **입력·인증 오류.** 잘못된 JSON과 세션 ID 없는 입력에서 관측 행은 0건이었다. 별도 HTTP 검사에서 잘못된 인증, MIME, JSON, UTF-8, 세션 ID, 채널, 크기 초과 요청을 거절했다. 두 번째 수집기를 같은 연결 파일로 시작하면 기존 파일을 보존하며 실패했다.
- **수집기 장애.** 닫힌 포트로 전달기를 호출했을 때 두 측정에서 314ms와 353ms 후 종료 코드 0, stdout·stderr 0바이트였다. HTTP 응답 지연과 표준 입력 미종료 실험도 각각 약 1.06초, 1.04초 후 같은 결과였다. 이 시간에는 Node 기동이 포함된다. 수집기가 꺼진 상태에서 실제 Codex 턴이 끝까지 진행되는지는 미검증이다.
- **Windows 명령 실행.** 생성된 Hook 명령을 PowerShell 5.1에서 실행해 공백·한글·작은따옴표 경로를 거쳐 예제 한 건을 전달했다. 다른 작업 경로에서도 동작했다. 설정 생성기는 UTF-8 파일을 만들고 같은 출력 파일에 다시 쓰기를 시도하면 종료 코드 1을 반환했다.

### 수집기가 보존하는 정보

전달기는 stdin에서 최대 4 MiB를 읽어 허용한 필드만 `127.0.0.1`에 보낸다. 수집기는 운영체제가 정한 포트와 매 실행 새 토큰을 사용하며, 형식을 확인한 관측만 stdout에 JSON 한 줄씩 기록한다. 진단은 stderr로 보낸다. `receivedAt`은 수신 시각이다. `nativeSessionId`와 `toolId`를 함께 읽어 세션을 구분하고, 작업 경로는 수집기 실행 동안만 비교할 수 있는 `projectRef`로 출력한다. 원천 세션 ID가 없는 이벤트는 버린다. 원천 `turn_id`나 `tool_use_id`가 없으면 출력에서도 생략한다.

전달기의 내부 제한 시간은 750ms, 생성된 Hook의 외부 제한 시간은 2초다. 수집기 연결에 실패해도 전달기는 빈 출력과 코드 0으로 종료한다. `live`와 `synthetic`은 실행자가 선택한 실험 표지이므로 실제 연동 근거를 남길 때는 CLI의 동작·신뢰 상태·수집 시각을 함께 기록한다. 연결 파일에는 로컬 토큰이 있으므로 현재 사용자 전용 디렉터리에 둔다. Windows에서는 상위 디렉터리 ACL을 상속한다.

## 신뢰한 실제 CLI에서 이어서 검증하는 방법

**준비 조건**은 정상 응답을 받을 수 있는 Codex CLI, Windows PowerShell, Node.js와 Git이다. 아래 명령은 새 테스트 저장소 세 개에만 프로젝트 범위 Hook 파일을 만든다. 이후 CLI에서 검토한 신뢰 결정은 Codex가 사용자 설정에 저장할 수 있다. 생성한 명령은 PowerShell의 호출 연산자를 쓰므로 Hook 실행 셸도 PowerShell이어야 한다. [프로젝트 Hook과 신뢰 검토](https://learn.chatgpt.com/docs/hooks#review-and-trust-hooks)

1. **수집용 터미널**에서 Amatta 루트를 열고 아래를 실행한다. 실험 경로를 출력한 뒤 수집기가 대기한다.

```powershell
$phaseLab = Join-Path $env:LOCALAPPDATA ('Amatta\phase0-' + [guid]::NewGuid().ToString('N'))
$phaseConnection = Join-Path $phaseLab 'connection.json'
foreach ($phaseName in 'project-a', 'project-b', 'project-c') {
    $phaseProject = Join-Path $phaseLab $phaseName
    $phaseConfig = Join-Path $phaseProject '.codex'
    New-Item -ItemType Directory -Path $phaseConfig -Force | Out-Null
    git -C $phaseProject init -q
    if ($LASTEXITCODE -ne 0) { throw '검증 저장소 초기화 실패' }
    node .\scripts\codex\hook-config.mjs $phaseConnection (Join-Path $phaseConfig 'hooks.json')
    if ($LASTEXITCODE -ne 0) { throw 'Hook 설정 생성 실패' }
}
$phaseLab
node .\src\main\collector.mjs $phaseConnection live
```

2. **CLI용 터미널**에서 아래 경로 자리에 방금 출력한 실험 경로를 넣는다. 먼저 테스트 저장소를 일반 프로젝트 신뢰 화면에서 검토하고 새 CLI를 연다. `/hooks`에서 프로젝트 출처의 8개 항목과 Node·전달기·연결 파일 경로를 확인한 뒤 실험할 항목을 신뢰한다. 검토를 마친 저장소마다 새 세션을 열어 시작 시점부터 수집한다.

```powershell
$phaseLab = '위에서 출력한 실험 경로'
$phaseCli = Join-Path $env:LOCALAPPDATA 'Programs\OpenAI\Codex\bin\codex.exe'
& $phaseCli -C (Join-Path $phaseLab 'project-a') -s read-only -a on-request
```

3. 아래 순서로 터미널에 보인 사실과 같은 시각에 수집된 `nativeSessionId`, `nativeTurnId`, `sourceEvent`를 대조한다. 한 요청을 여러 번 반복할 때도 결과를 개별 요청에 대응시킨다.

| 실험 | 대조할 내용 |
| --- | --- |
| 세션·응답 | A에서 두 세션, B와 C에서 한 세션씩 동시에 연다. 각 CLI에 짧은 답을 요청해 `SessionStart → UserPromptSubmit → Stop` 수신 여부와 서로 다른 원천 ID를 기록한다. 다른 Hook으로 작업이 이어지는 경우 같은 턴의 후속 활동도 확인한다. |
| 승인·해소 | 읽기 전용 실험 저장소에서 빈 테스트 파일 하나를 만드는 무해한 작업을 요청한다. 실제 승인 화면이 나온 경우에만 종류·시각·사용자 선택과 이후 이벤트를 기록한다. 허용과 거절을 별도 실행에서 비교한다. 카드가 없거나 같은 요청으로 연결할 근거가 없으면 해당 칸은 미검증으로 둔다. |
| 구조화된 질문·일반 질문 | Plan 모드에서 선택형 질문을 요청해 실제 선택 UI가 열리는지 확인하고 답변 전후를 기록한다. 별도 턴에서 답을 일반 질문 문장으로 끝내게 한 뒤 두 기록을 비교한다. `?`, `Stop` 또는 도구 이름만으로 입력 대기를 확정하지 않는다. |
| 종료·수집기 장애 | 진행 중 중단, 정상 종료, 재개를 각각 관측한다. 수집기만 종료한 뒤 같은 짧은 작업을 다시 실행해 CLI가 응답하고 승인 정책과 Hook 오류 표시가 어떻게 되는지 기록한다. |

4. 수집용 터미널에 `q`를 입력하고 Enter를 누른다. 이 환경에서 `q`로 정상 종료하고 연결 파일이 삭제되는 것을 확인했다. 자동화 PTY에서는 `Ctrl+C` 입력만으로 수집기가 종료되지 않은 경우가 있었다. 강제 종료 후에는 해당 프로세스가 끝났는지 확인하고 **그 실행의** `connection.json`을 지운다. 이 절차가 만든 세 저장소의 `.codex/hooks.json`만 제거하면 실험 연동이 해제된다. 다른 Hook을 나중에 보탠 경우에는 파일을 백업하고 Amatta 전달 명령 항목만 제거한다. 기존 파일이 있는 프로젝트에 적용할 때도 먼저 백업하고 `hook-config.mjs`의 stdout으로 미리 본 이벤트 그룹만 병합한다.

**남은 실환경 검증**에는 승인 거절과 다른 승인 종류, 선택형 질문 취소, 다른 Hook이 `Stop` 뒤에 작업을 계속하는 경우, 세 프로젝트 동시 Hook 수집, 세션 재개·종료·중단, 수집기가 꺼진 상태의 실제 CLI 턴이 있다. 요청 ID로 표시·해소를 추적하려면 App Server에서 독립 터미널의 요청을 관찰할 수 있는 범위와 요청을 처리할 주체를 별도로 검증해야 한다.

## 1단계 수집기와 상태 관리

2026-11-29 KST, Windows PowerShell 5.1.26100.10068, Node.js 24.7.0에서 `node --test` 17건(합성 상태 전이 16건, 실수신 기록 재생 1건)과 루프백 통합 검증이 통과했다. 설치된 CLI는 `codex-cli 0.172.0`이다. 이 단계의 실제 CLI 자료는 전날 수집한 Hook 기록이다.

| 검증 경로 | 관측 결과 |
| --- | --- |
| 0단계 실수신 JSONL 재생 | 동일 경로의 두 세션, 네 턴, 14건을 상태 저장소에 입력했다. 네 `Stop`에서 실행 상태와 현재 대기는 모두 미확인이었다. Plan 선택형 질문에서는 도구 활동만 기록됐다. 다른 세션의 명령 승인 요청 1건은 도구 종료와 `Stop` 뒤에도 `waiting=unknown`, `resolution=unknown`이었다. 세션·턴·도구 호출 ID와 프로젝트 참조만 가명으로 바꿨다. [재생 자료](../tests/fixtures/observed-codex-hooks.jsonl) |
| 합성 상태 전이 | 같은 턴의 종료 신호 뒤 작업 재개, 중복 전송, 순서가 뒤바뀐 턴 제출·도구 활동·종료, 복수 요청, 해소가 먼저 도착하거나 대상이 모호한 경우를 검사했다. 같은 경로의 세션, 도구 간 ID 충돌, 검증된 채널 대응, 하위 작업, 신선도, 재시작도 검사했다. 명시적 요청·해소 이벤트는 테스트용 어댑터의 가정이다. [상태 전이 테스트](../tests/session-store.test.mjs) |
| 합성 Hook → 전달기 → 루프백 수집기 → 상태 조회 | 기존 8종 예제 11건과 추가 전송 5건을 세 세션에서 검사했다. 구형 전달도 수신했고, 같은 전달 두 건이 동시에 도착했을 때 요청은 한 번 추가됐다. 과거 턴의 승인은 해당 턴에 보존됐다. 토큰 없는 상태 조회, 잘못된 전달 ID·시각·하위 에이전트 ID는 거절됐다. 수집기 종료 후 전달기는 빈 stdout·stderr와 종료 코드 0으로 끝났다. [통합 검증기](../scripts/codex/verify.mjs) |

재현 명령은 프로젝트 루트에서 `node --test`와 `node .\scripts\codex\verify.mjs`다. 인증된 `GET /state`의 `sessions`에 세션 요약, 턴, 턴 ID 없는 관측, 요청 목록이 담긴다. `lastObservedAt`은 현재 상태의 근거를 수신한 시각이고 `lastReceivedAt`은 과거 턴·하위 작업까지 포함해 마지막으로 중복이 아닌 관측을 수신한 시각이다. 대기·해소 판정의 지원 범위는 `capabilities`에서 조회한다. [실행·조회 예시](../README.md)

실시간 CLI 세션의 신규 연동 검증은 이 단계에서 수행하지 않았다. 원천 순서나 요청 ID가 없는 Hook의 판별 한계, 세션 키와 재시작 기준은 [구현 결정](DECISIONS.md)에 기록했다. 위의 0단계 실환경 미검증 항목은 계속 남아 있다.
