# Amatta 기술 검증 기록

2026-11-28 KST · Windows 네이티브 · Codex CLI `0.172.0` · Codex Hook 어댑터 `0.1.0`

**응답 종료 신호와 명령 승인 요청에 대한 1단계 진입 최소 기준을 충족했다.** 같은 Windows 프로젝트에서 실제 Codex 세션 두 개를 원천 세션 ID로 구분했고, 기존 수집기가 네 턴에서 Hook 14건을 받았다. 짧은 응답과 일반 질문 뒤의 `Stop`, 명령 승인 카드 한 건에 대응하는 `PermissionRequest`, Plan 선택형 질문 답변 전후의 도구 호출을 확인했다. 현재 Hook 어댑터에서 승인·입력 요청의 ID별 대기와 해소 판정은 미지원이다.

1단계에서 기존 기록을 상태 저장소에 재생한 결과와 합성 검증은 [1단계 검증](#1단계-수집기와-상태-관리)에 정리했다.

## ChatGPT Windows 앱 알림 수집 가능성 · 2026-12-04

Windows 26H2에서 Amatta 1.0.0의 기존 수집기와 ChatGPT 패키지 `OpenAI.Codex` 버전 `26.1123.12889.0`을 확인했다.

| 대상과 수집 경로 | 이 PC에서 확인한 결과 | 지원 판단 |
| --- | --- | --- |
| 로컬 Work·Codex 작업의 프로젝트 Hook | 실행 중인 Amatta 수집기에서 `evidence=live`와 이번 Codex 세션 ID의 일치를 확인했다. 이 세션에서 `PreToolUse`, `PostToolUse`, `PermissionRequest`를 수신했다. | 일부 지원. Hook이 연결된 로컬 프로젝트에서 도구 활동과 승인 요청 신호를 확인했다. 이번 실험에서 데스크톱 응답 종료 배너와 `Stop`의 대응은 미검증이다. |
| ChatGPT가 Windows 알림 센터에 보낸 알림 | 실제 사용자 계정의 `Get-StartApps`에서 ChatGPT의 앱 ID가 `OpenAI.Codex_2p2nqsd0c76g0!App`이었다. Windows 알림 발신자 설정에서 같은 ID에 `LastNotificationAddedTime` 값이 있었다. | Amatta 실수신 미검증. 발신자 기록만으로 알림을 발생시킨 대화나 종류를 알 수 없다. |

OpenAI는 로컬에서 실행·조정되는 Work와 Codex의 Hook을 지원한다. 데스크톱 설정에서는 턴 완료 알림을 항상 표시하거나 앱이 백그라운드일 때만 표시하도록 설정할 수 있고, 승인·질문 알림도 조절할 수 있다. 일반 채팅의 모든 응답에 Windows 알림이 생기는지는 미검증이다. [로컬·클라우드 Hook 적용 범위](https://learn.chatgpt.com/docs/hooks#hooks-with-cloud-orchestration) · [ChatGPT 데스크톱 알림 설정](https://learn.chatgpt.com/docs/notifications)

Windows 알림 수신을 검증하려면 패키지 매니페스트에 `userNotificationListener`를 선언하고, UI에서 사용자의 알림 읽기 동의를 받아야 한다. 권한은 다른 앱의 알림에도 적용되므로, 실험에서는 내용에 접근하기 전에 ChatGPT 앱 ID로 거르고 도착 시각과 알림 ID만 비교한다. 현재 NSIS 배포에는 리스너가 없다. 다음 검증은 일반 채팅에서 응답을 한 번 받은 뒤 Windows 알림 센터와 리스너 양쪽에 같은 새 알림이 나타나는지 대조하는 것이다. [Microsoft 알림 리스너](https://learn.microsoft.com/en-us/windows/apps/develop/notifications/app-notifications/notification-listener) · [기존 설치 프로그램에 패키지 ID 추가](https://learn.microsoft.com/en-us/windows/apps/desktop/modernize/grant-identity-to-nonpackaged-apps-overview)

### 1단계 검증 도구와 재현 방법

Windows x64에서 [빌드 스크립트](../scripts/chatgpt/build-probe.ps1)로 개발용 패키지를 생성했다. .NET Framework의 C# 컴파일러와 Windows 메타데이터를 사용한다. 패키지 ID는 `Amatta.ChatGPTNotificationProbe`다. 실제 사용자 계정에서 등록을 시도했으나, 이 PC의 Windows가 서명되지 않은 개발용 패키지를 `0x80073CFF`로 차단했다. 권한 대화상자, 허용·거절·철회, 일반 채팅 알림 실수신은 미검증이다.

빌드된 실행 파일의 알림 판정 코드에 합성 입력 6건을 주입했다. 시작 전 알림을 제외하고 새 알림을 수용했으며, 같은 시각을 다른 시간대로 전달한 중복도 제외했다. 같은 ID의 새 시각과 같은 시각의 다른 ID는 각각 수용했고, 재시작 전 알림은 제외했다. 매니페스트의 알림 읽기 권한 선언과 로고 3종의 크기도 확인했다.

**현재 PC에서 알림 발신 확인.** 저장소에서 `npm.cmd run test:chatgpt`를 실행한다. 일반 채팅에 질문을 보내고 다른 앱으로 전환한 뒤, Windows 알림 센터에서 직접 본 결과를 입력한다. 명령은 테스트 전후의 ChatGPT 발신 시각(`LastNotificationAddedTime`), 앱 알림 권한(`ToastNotifier.Setting`), 현재 사용자의 표시 모드(`NotificationMode`)를 보여 준다. 발신 시각만으로 대화를 식별할 수 없다. `npm.cmd run test:chatgpt -- --status`는 현재 값만 조회한다.

**Windows 11 x64에서 수신 도구 실행.** `release/Amatta-ChatGPT-Notification-Probe-x64.msix`가 준비된 프로젝트에서 `npm.cmd run test:chatgpt:listener`를 실행한다. 전용 패키지가 없으면 Windows가 모든 사용자용 설치에 관리자 승인을 요청한다. 설치 후 검증 창의 **알림 읽기 시작**을 눌러 알림 접근을 허용할 수 있다. 아래의 실험 순서로 Windows 알림 센터와 검증 창을 대조한다. 일반 채팅의 출력 문구와 시스템 알림 내용은 수집하지 않는다. [Microsoft의 Windows 11 테스트 패키지 설치 안내](https://learn.microsoft.com/windows/msix/package/unsigned-package)

MSIX를 다시 만들 때는 Windows PowerShell에서 `.\scripts\chatgpt\build-probe.ps1 -MakeAppx '설치된 Windows SDK의 x64 makeappx.exe 경로'`를 사용한다. 이 PC에서는 Microsoft MakeAppx 10.0.26100.8249로 빌드한 MSIX의 패키지 ID, 알림 읽기 권한, 파일 목록과 실행 파일·로고의 해시를 확인했다. 테스트 MSIX의 이름은 `Amatta.ChatGPTNotificationProbe.Test`다. 이 패키지를 모든 사용자에서 정리하려면 관리자 PowerShell에서 `Get-AppxPackage -AllUsers -Name Amatta.ChatGPTNotificationProbe.Test | Remove-AppxPackage -AllUsers`를 실행한다.

이 PC에서 `npm.cmd run test:chatgpt:listener`로 관리자 승인을 거쳐 테스트 MSIX 등록에 성공했다. 설치 경로에서 `NotificationProbe.exe`가 실행됐고, 사용자가 접근을 허용한 검증 창에서 새 ChatGPT 알림을 기다리는 상태를 확인했다.

2026-12-04의 일반 채팅 실험 1회에서 사용자는 응답 후 Windows 알림 센터에 새 ChatGPT 알림이 없었다고 보고했다. 검증 창에는 0건이었고 ChatGPT 발신자의 마지막 등록 시각은 전날 그대로였다. Windows 알림 서비스 두 개는 실행 중이었다. 이번 실험은 일반 채팅의 알림 발신이나 리스너 실수신을 입증하지 않는다. 같은 조건에서 Windows 알림 센터에 실제로 도착한 ChatGPT 알림을 확보해 다시 대조해야 한다.

사용자는 ChatGPT의 응답 완료 알림을 **항상**으로 설정했다고 확인했다. Windows에서 ChatGPT 앱 ID로 조회한 `ToastNotifier.Setting`은 `Enabled`였다. 대조 실험에서는 등록된 Amatta 발신자로 진단 알림 한 건을 보내고 그 알림의 고유 태그와 그룹이 Amatta의 Windows 알림 기록에 들어간 것을 확인했다. 이 대조 결과의 범위는 Amatta의 발신과 Windows 알림 센터까지다. ChatGPT 발신자만 표시하는 검증 창은 별도로 확인해야 한다.

**개발용 패키지 등록이 허용된 Windows x64 PC**에서는 기존 ZIP 방식도 쓸 수 있다. 소스를 직접 빌드할 경우 저장소 루트의 Windows PowerShell로 실행한다.

```powershell
.\scripts\chatgpt\build-probe.ps1
Add-AppxPackage -Register (Resolve-Path .\release\chatgpt-notification-probe\AppxManifest.xml).Path
```

빌드 결과만 옮길 때는 `release/Amatta-ChatGPT-Notification-Probe-x64.zip`을 개발용 PC에 복사하고 압축을 푼다. 압축을 푼 폴더에서 `Add-AppxPackage -Register (Resolve-Path .\AppxManifest.xml).Path`를 실행한다. 등록을 해제할 때까지 해당 폴더를 유지한다.

1. 시작 메뉴에서 **Amatta ChatGPT 알림 검증**을 열고 **알림 읽기 시작**을 누른다. 먼저 권한을 거절해 수집이 멈추는지 확인한다. Windows의 알림 액세스 설정에서 검증 앱을 허용한 뒤 다시 시작한다.
2. 시작 전에 알림 센터에 남은 ChatGPT 알림이 목록에 뜨지 않는지 확인한다. ChatGPT 일반 채팅에 짧은 요청을 보내고 다른 창으로 전환한다. Windows 알림 센터에 새 ChatGPT 알림이 나타나면 검증 창에 같은 시각의 알림이 하나만 남는지 대조한다. Windows 알림 자체가 없으면 그 조건도 기록한다.
3. 다른 앱의 알림이 목록에 뜨지 않는지, Windows에서 검증 앱의 알림 읽기 권한을 철회하면 수집이 멈추는지 확인한다. 검증 창은 1초 간격으로 알림 센터를 조회하므로 조회 사이에 추가됐다 사라진 알림은 놓칠 수 있다. 결과는 창에만 표시한다.
4. 검증 후 창을 닫고 아래 명령으로 검증 앱 등록을 해제한다.

```powershell
Get-AppxPackage -Name Amatta.ChatGPTNotificationProbe | Remove-AppxPackage
```

## ChatGPT Windows 일반 채팅 재검증 · 2026-12-05

**ChatGPT 데스크톱 일반 채팅의 응답 완료 알림 수신은 Amatta v1.0.0 Windows 설치본에서 미지원이다.** 설치본에는 Windows 알림을 읽는 리스너가 없으며, 별도 진단 명령으로 일반 채팅이 Windows에 알림을 보냈는지 확인했다.

이번 사용자 계정의 ChatGPT 패키지는 `OpenAI.Codex` 버전 `26.1120.6357.0`이었다. Windows가 보고한 ChatGPT 알림 권한은 `Enabled`였고 전역 알림과 Windows 푸시 알림 서비스도 켜져 있었다. 이 계정에는 전용 리스너 패키지 `Amatta.ChatGPTNotificationProbe.Test`가 등록되어 있지 않았다.

| 확인한 조건 | 관측 결과 (한국 시각) |
| --- | --- |
| 일반 채팅에 질문을 보낸 직후 다른 앱으로 전환 | 사용자는 응답 후 `Win + N`에서 새 ChatGPT 알림을 보지 못했다. ChatGPT 발신 시각은 전후 모두 13:29:00이었다. 이때의 표시 모드는 측정하지 않았다. |
| 방해 금지 스위치와 실제 표시 모드 비교 | 사용자가 확인한 방해 금지 스위치는 꺼져 있었다. 14:46부터 6분간 2초 간격으로 조회한 표시 모드는 `AlarmsOnly`였다. 같은 로그인 세션에서 집중 세션은 비활성, Windows 셸 상태는 `QUNS_BUSY`였다. |
| Amatta 테스트 알림을 보낸 14:57의 대조 실험 | Windows 표시 모드는 전후 `Unrestricted`였다. Amatta의 고유 태그·그룹이 Windows 알림 기록에 들어갔고 Amatta 발신 시각도 갱신됐다. |
| 일반 채팅에 다시 질문하고 다른 앱으로 전환 | ChatGPT 알림 권한은 전후 `Enabled`, 표시 모드는 전후 `Unrestricted`였다. 사용자는 `Win + N`에서 이번 대화의 알림을 보지 못했고, ChatGPT 발신 시각은 다시 13:29:00 그대로였다. |

`AlarmsOnly`에서는 일반 배너가 억제된다. `QUNS_BUSY`는 전체 화면이나 프레젠테이션 설정에서 보고될 수 있다. 표시 모드가 바뀐 이유는 확인되지 않았다. [Microsoft 알림 표시 모드](https://learn.microsoft.com/en-us/uwp/api/windows.ui.notifications.toastnotificationmode?view=winrt-28000) · [Windows 셸 알림 상태](https://learn.microsoft.com/en-us/windows/win32/api/shellapi/ne-shellapi-query_user_notification_state)

두 차례 모두 Windows 알림 센터와 ChatGPT 발신 기록에서 새 알림을 확인할 수 없었다. 두 번째 관측은 Windows의 표시 제한만으로 설명하기 어렵다. 일반 채팅 응답이 알림 센터에 도착하는 조건을 재현하면 같은 알림을 리스너가 받는지 대조할 수 있다. [ChatGPT 데스크톱 알림 안내](https://learn.chatgpt.com/docs/notifications) · [후속 수신 검증 #11](https://github.com/garlatonic/amatta/issues/11)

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

### Codex 수집기 중지·재개·턴 중단 · 2026-11-30

Windows의 검증용 `project-a`에서 Codex CLI 0.172.0을 `-s read-only -a on-request --no-alt-screen`으로 실행했다. 기존 프로젝트 Hook 8종을 유지하고 같은 대화형 세션을 사용했다. 시각은 KST다.

| 동작 | 터미널과 수집기에서 대조한 결과 |
| --- | --- |
| 수집기 가동 | 22:58:42~44에 `SessionStart(startup) → UserPromptSubmit → Stop`을 수신했다. 터미널 응답은 `AMATTA-CONTROL-READY`였고 알림 스트림에는 Codex의 종료 신호 한 건이 들어왔다. |
| 수집기 중지 | 전용 수집기를 종료하고 연결 파일 부재와 기존 루프백 포트의 연결 거부를 확인했다. 같은 터미널의 다음 턴에서 `AMATTA-OFFLINE-READY` 응답과 입력창 복귀를 확인했다. 두 턴 모두 도구 호출이 없었다. 재가동 전까지 기록은 세 행이었고 프로젝트 Hook 파일의 해시도 같았다. |
| 수집기 재가동 후 연결 해제·재개 | `/exit`에서 CLI는 연결 해제와 재개 명령을 표시했다. 재개 명령을 실행하기 직전 새 수집기 기록은 0행이었다. 같은 ID로 `codex resume`를 실행하자 23:02:28~34에 `SessionEnd → SessionStart(resume) → UserPromptSubmit → Stop`이 수신됐고, 터미널 답은 `AMATTA-RESUMED`였다. 네 관측의 원천 세션 ID가 모두 원래 세션과 같았다. `SessionEnd`의 생성 시점과 원인은 미확인이다. |
| 진행 중인 턴에서 Esc | 터미널이 작업 중일 때 Esc를 눌렀다. 터미널에 `Conversation interrupted`가 표시됐다. 23:03:36~39에 같은 턴 ID로 `UserPromptSubmit → Interrupt`가 수신됐고 Amatta의 실행 상태는 `working → interrupted`로 바뀌었다. |
| 재개한 터미널 닫기 | 중단된 턴의 입력창에서 다시 `/exit`를 실행했다. 수집기를 닫기 전 23:05:13에 같은 세션의 `SessionEnd` 한 건을 추가로 수신했고 상태는 `ended`였다. 프로세스 강제 종료는 시험하지 않았다. |

## Amatta Hook 지원표

2026-12-02에는 Windows PowerShell에서 `codex.cmd` 0.172.0으로 서로 다른 임시 Git 프로젝트 세 개를 동시에 열었다. 각 프로젝트의 Hook을 등록한 뒤 사용자가 짧은 응답을 요청했다. Windows에 설치한 Amatta의 실제 수집기에서 서로 다른 Codex 세션 세 개가 각각 자기 프로젝트 경로로 표시됐다. 각 세션의 최근 기록은 `SessionStart → UserPromptSubmit → Stop`이었다. 조회 시점에는 세 세션 모두 마지막 신호가 `Stop`이었다. 세 턴의 실행 시간이 서로 겹쳤는지와 배너 클릭은 이 관측으로 판정하지 않았다.

아래 평가는 `codex / 0.172.0 / 어댑터 0.1.0 / hook / Windows PowerShell` 조합에 적용한다. **미검증**은 이 환경에서 실수신 근거가 더 필요한 기능이다. **미지원**은 현재 어댑터가 해당 판정을 제공하지 않는 기능이다.

| 기능 | 상태 | 확보한 근거와 남은 조건 |
| --- | --- | --- |
| 세션 등록·다중 세션·재개·종료 | 일부 지원 | 같은 경로의 두 세션과 서로 다른 세 프로젝트에서 실행한 세션을 구분했다. `codex resume`에서 기존 ID의 `SessionStart(resume)`를 수신했다. 정상·강제 종료 구분은 미검증 |
| 입력 제출·도구 활동·중단 | 일부 지원 | 입력 제출, Plan 모드에서 도구 호출 전후를 실수신했다. 작업 중 Esc 한 건에서 같은 턴의 `Interrupt`와 중단 표시를 대조했다. 프로세스 강제 종료 시의 동작은 미검증 |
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
- **수집기 장애.** 닫힌 포트로 전달기를 호출했을 때 두 측정에서 314ms와 353ms 후 종료 코드 0, stdout·stderr 0바이트였다. HTTP 응답 지연과 표준 입력 미종료 실험도 각각 약 1.06초, 1.04초 후 같은 결과였다. 이 시간에는 Node 기동이 포함된다. 실제 Codex 턴의 결과는 위의 수집기 중지 실험에 기록했다.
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

**남은 실환경 검증**에는 승인 거절과 다른 승인 종류, 선택형 질문 취소, 다른 Hook이 `Stop` 뒤에 작업을 계속하는 경우, 정상·강제 종료 구분, 수집기가 꺼진 동안 승인이 필요한 작업이 있다. 요청 ID로 표시·해소를 추적하려면 App Server에서 독립 터미널의 요청을 관찰할 수 있는 범위와 요청을 처리할 주체를 별도로 검증해야 한다.

## 1단계 수집기와 상태 관리

12월 2일의 세 프로젝트 실험에서 사용자가 세 터미널을 닫은 뒤 다시 조회하자 원래 세 세션 모두에 각각 `SessionEnd`가 추가되고 `execution=ended`로 바뀌었다. 개별 창을 닫은 방식은 확인하지 않았다. 별도로 연 CLI에서 `/exit`는 종료 코드 0과 분리 안내를 반환했지만 이 추가 실행에 대응하는 네 번째 세션 기록은 없었다.

2026-11-29 KST, Windows PowerShell 5.1.26100.10068, Node.js 24.7.0에서 `node --test` 17건(합성 상태 전이 16건, 실수신 기록 재생 1건)과 루프백 통합 검증이 통과했다. 설치된 CLI는 `codex-cli 0.172.0`이다. 이 단계의 실제 CLI 자료는 전날 수집한 Hook 기록이다.

| 검증 경로 | 관측 결과 |
| --- | --- |
| 0단계 실수신 JSONL 재생 | 동일 경로의 두 세션, 네 턴, 14건을 상태 저장소에 입력했다. 네 `Stop`에서 실행 상태와 현재 대기는 모두 미확인이었다. Plan 선택형 질문에서는 도구 활동만 기록됐다. 다른 세션의 명령 승인 요청 1건은 도구 종료와 `Stop` 뒤에도 `waiting=unknown`, `resolution=unknown`이었다. 세션·턴·도구 호출 ID와 프로젝트 참조만 가명으로 바꿨다. [재생 자료](../tests/fixtures/observed-codex-hooks.jsonl) |
| 합성 상태 전이 | 같은 턴의 종료 신호 뒤 작업 재개, 중복 전송, 순서가 뒤바뀐 턴 제출·도구 활동·종료, 복수 요청, 해소가 먼저 도착하거나 대상이 모호한 경우를 검사했다. 같은 경로의 세션, 도구 간 ID 충돌, 검증된 채널 대응, 하위 작업, 신선도, 재시작도 검사했다. 명시적 요청·해소 이벤트는 테스트용 어댑터의 가정이다. [상태 전이 테스트](../tests/session-store.test.mjs) |
| 합성 Hook → 전달기 → 루프백 수집기 → 상태 조회 | 기존 8종 예제 11건과 추가 전송 5건을 세 세션에서 검사했다. 구형 전달도 수신했고, 같은 전달 두 건이 동시에 도착했을 때 요청은 한 번 추가됐다. 과거 턴의 승인은 해당 턴에 보존됐다. 토큰 없는 상태 조회, 잘못된 전달 ID·시각·하위 에이전트 ID는 거절됐다. 수집기 종료 후 전달기는 빈 stdout·stderr와 종료 코드 0으로 끝났다. [통합 검증기](../scripts/codex/verify.mjs) |

재현 명령은 프로젝트 루트에서 `node --test`와 `node .\scripts\codex\verify.mjs`다. 인증된 `GET /state`의 `sessions`에 세션 요약, 턴, 턴 ID 없는 관측, 요청 목록이 담긴다. `lastObservedAt`은 현재 상태의 근거를 수신한 시각이고 `lastReceivedAt`은 과거 턴·하위 작업까지 포함해 마지막으로 중복이 아닌 관측을 수신한 시각이다. 대기·해소 판정의 지원 범위는 `capabilities`에서 조회한다. [실행·조회 예시](../README.md)

실시간 CLI 세션의 신규 연동 검증은 이 단계에서 수행하지 않았다. 원천 순서나 요청 ID가 없는 Hook의 판별 한계, 세션 키와 재시작 기준은 [구현 결정](DECISIONS.md)에 기록했다. 위의 0단계 실환경 미검증 항목은 계속 남아 있다.

## 2단계 데스크톱 화면

2026-11-29 KST, Windows PowerShell, Node.js 24.7.0, npm 11.12.1에서 검증했다. 데스크톱 실행 환경은 Electron 45.5.0, React 19.3.1, TypeScript 7.0.2, Vite 8.4.0이다. Playwright Core 1.65.1이 격리한 사용자 프로필에서 Windows Electron 창을 열었다.

| 검증 경로 | 확인한 동작 |
| --- | --- |
| `npm.cmd run build` | 엄격한 TypeScript 검사와 Vite 프로덕션 빌드 통과. Electron이 로컬 번들을 로드했다. |
| `node --test` | 21건 통과. 기존 상태 규칙과 실수신 기록 재생, 데스크톱용 활동·경로, 1단계 수집기 호환, 설정 저장을 포함한다. |
| `node .\scripts\codex\verify.mjs` | 실제 전달기·수집기 프로세스에서 합성 Hook 8종, 세션 3개, 수신 47건 통과. 세션당 최근 30건의 순서와 상한, 기존 로그·일반 상태 조회의 경로 비공개를 확인했다. |
| `npm.cmd run verify:desktop` | 수집기가 없을 때 연결 실패가 표시됐고, 수집기를 시작하자 빈 목록으로 복구됐다. 같은 경로의 승인 요청 세션과 작업 중 세션, 별도의 종료 세션을 대상으로 정렬·필터·상세·지원 범위·경로 복사 요청·설정 저장을 확인했다. 창을 닫고 수신한 `Stop`과 변경한 설정이 재실행한 창에 표시됐다. |

화면 검증은 **실제 Windows 창 + 실제 수집기 + 합성 Hook** 조합이다. 테스트는 사용자의 클립보드를 보존하기 위해 운영체제에 쓰는 마지막 호출만 대체하고 복사할 값을 확인했다. 창의 sandbox, context isolation, Node 통합 비활성화도 실행 중 확인했다. 빈 화면·세션 목록·설정 화면은 실제 창을 캡처해 배치를 확인했다. [Electron 화면 검증 스크립트](../scripts/verify-dashboard.mjs) · [Playwright Electron API](https://playwright.dev/docs/api/class-electron)

새 Codex 세션을 실행해 데스크톱에서 대조하는 실험은 이번 단계에 포함하지 않았다. 알림 설정값은 저장되며, Windows 알림 전송·트레이·패키징은 후속 단계에서 검증한다.

### shadcn/ui 대시보드 · 2026-11-30

Windows에서 엄격한 타입 검사와 프로덕션 빌드, 단위 테스트 21건, 전달기·수집기 루프백 검증 47건이 통과했다. 공식 shadcn/ui 컴포넌트와 Tailwind CSS 4.3.5를 사용한다.

이날 Electron 45.5.0 실행 파일은 Windows Device Guard에 의해 시작 전 차단됐다. 새 디자인은 Windows의 Microsoft Edge 158.0.4370.45에서 같은 프로덕션 번들을 열어 검증했다. 브라우저 검증용 연결이 preload와 IPC를 대체하고, 실제 상태 조회·설정 저장 코드가 독립 수집기의 합성 Hook을 읽는다. Electron 창 수명과 IPC의 마지막 실측은 위의 11월 29일 결과다.

1280×840 및 800×600에서 세션 선택, 목록 필터, 사이드바 접기·키보드로 다시 열기, 경로 복사 값, 감지 지원 범위 펼치기, 설정 스위치 저장·재시작을 확인했다. 좁은 창에서 필터·상태 배지가 잘리지 않고 목록과 본문에 가로 스크롤이 생기지 않았다.

두 너비에서 헤더·세션 제목·요청 기록·최근 활동·구분선의 왼쪽 좌표, 사이드바의 바깥 여백과 텍스트 열 좌표를 각각 1 CSS px 오차 이내로 대조했다. 빈 화면과 설정 제목도 헤더와 정렬된다. 필터의 한글 ‘전체’는 Chromium의 실제 렌더링 글꼴 조회에서 내장 Pretendard로 확인했다. 버튼·필터는 14px, 배지·시각은 12px였다. [1280×840 캡처](desktop-dashboard.png) · [800×600 캡처](desktop-dashboard-compact.png)

상단 요약 아이콘 세 개에 마우스를 올리거나 키보드 포커스를 옮기면 항목 이름·현재 값·설명을 확인할 수 있고 Escape로 툴팁이 닫혔다. 수집기 미연결 시 두 수치가 미확인으로, 연결 후 빈 목록에서는 0개로 표시됐다. 알림 일시 정지 아이콘은 저장한 설정을 재시작 후에도 반영했다. [툴팁 캡처](desktop-summary-tooltip.png)

브라우저에서 재현하려면 `npm.cmd run verify:desktop -- --renderer-only`를 실행한다. Electron 실행 환경에서는 기본 `npm.cmd run verify:desktop`으로 preload와 IPC까지 확인한다.

### 사이드바 접기 · 2026-12-01

Windows Electron과 Edge에서 800×600 창에 합성 세션을 표시했다. 사이드바가 280px에서 60px로 줄어드는 중간 프레임에서 본문이 함께 넓어지는 것을 확인했다. 접은 뒤에도 작업 중 필터·선택 세션·펼쳐 둔 상세 정보가 유지됐고 Tab 키로 세션과 설정 아이콘을 차례로 선택할 수 있었다. 동작 줄이기에서는 너비가 즉시 바뀌었다. Edge에서 설정 본문을 64px 내린 뒤에도 열기·접기 양방향에서 스크롤 위치가 유지됐다. [세션 상세 화면의 전환](desktop-sidebar.gif)

아이콘 정렬을 보정하기 전에는 60px 레일에서 세션과 설정 아이콘이 버튼 중심보다 4px 왼쪽에 있었다. 보정 후 Edge의 800×600·1280×840 창에서 두 아이콘과 버튼의 가로 중심은 모두 29.5px였다. Windows Electron에서도 열기·세션·설정 버튼과 아이콘 중심의 차이가 1 CSS px 이내였다.

같은 Electron 검증에서 152×116 DIP 캐릭터 위젯을 옮겨 숨기고 앱을 다시 시작했다. 설정의 **주 화면에 위젯 표시**를 누르자 주 모니터 작업 영역 상단 중앙에 1 DIP 이내 오차로 나타났다. 앱을 다시 실행했을 때에도 같은 위치에서 표시됐다.

### 사이드바 시간 표시 · 2026-12-01

Windows Edge에서 합성 하위 작업 이벤트를 보내 세션의 마지막 상태 확인 시각과 수신 시각이 달라진 경우를 검사했다. 화면의 시계를 마지막 수신 후 59.999초, 1분, 1시간, 24시간으로 옮기자 새 이벤트 없이 사이드바가 각각 `방금`, `1분 전`, `1시간 전`, `1일 전`으로 바뀌었다. 시간에 마우스를 올릴 때 쓰는 문구에는 상세의 마지막 수신 시각과 같은 날짜·시·분·초가 담겼다. 개발용 Electron 실행은 Windows Device Guard가 차단했다.

### Windows 제목 표시줄 · 2026-12-03

Windows 125% 배율에서 임시 프로필의 Electron 대시보드를 실행했다. 창 버튼 영역의 왼쪽과 안쪽, 창 오른쪽 끝 근처를 캡처해 같은 높이에서 하단 구분선의 색이 일치하는지 확인했다. 파일 메뉴로 설정을 열고, 편집 메뉴의 **모두 선택**을 누르면 기존 입력란에 포커스가 돌아와 글자 전체가 선택됐다. 사이드바를 접고 펼치기, 뒤로·앞으로 설정과 세션을 다시 열기, 뒤로 간 뒤 다른 세션을 선택하면 앞으로 가기가 비활성화되는 동작도 확인했다. 합성 세션을 사용한 Electron 대시보드 검증과 Edge 렌더러 검증이 통과했다.

Windows에서 개발용 Electron으로 임시 프로필의 대시보드를 열고, 표시된 창의 셸 속성을 `SHGetPropertyStoreForWindow`로 읽었다. 작업표시줄 그룹은 `io.github.garlatonic.amatta.Dev`, 표시 이름은 `Amatta`, 아이콘은 저장소의 `src/main/amatta.ico,0`이었다. 재실행 명령이 현재 Electron 실행 파일과 앱 폴더의 절대 경로를 가리키는 것도 확인했다. [Windows 작업표시줄 아이콘 속성](https://learn.microsoft.com/windows/win32/properties/props-system-appusermodel-relaunchiconresource)

### 동작 미리보기와 알림 본문 · 2026-12-03

Windows Edge의 합성 세션에서 기본 여우의 동작 선택 목록을 열고, 화살표와 Enter로 작업 중 동작을 선택했다. Esc를 누르면 선택한 값이 유지되고 포커스가 선택 버튼으로 돌아왔다. 마우스로 동작을 바꾼 뒤 미리보기의 실제 프레임 주기를 확인했다. 화면의 콘텐츠 보안 정책도 통과했다. [현재 대시보드 캡처](dashboard-session.png)

단위 테스트 94건이 통과했다. 예전 상세 요약 설정이 켜져 있어도 같은 종류의 알림은 같은 한 문장으로 보이며, 클릭 대상에는 각각 다른 세션 ID가 남는다. Edge 개인 모드에서는 브라우저 알림 객체를 대체해 종료 알림의 클릭 핸들러를 실행했다. 다른 세션을 보던 화면이 해당 프로젝트 상세로 이동했고 읽지 않은 점이 사라졌다. 실제 Windows 알림 센터에서 사용자가 배너를 클릭하는 과정은 이 검증에서 다루지 않았다.

Electron 대시보드 검증은 첫 실행에서 두 번째 세션의 미열람 점을 기다리다 시간 초과가 났고 새 임시 프로필로 재실행했을 때 전체 시나리오가 통과했다.

### 새 여우 시트와 릴리스 후보 · 2026-12-03

4열·8행 여우 시트(887×1774)의 SHA-256은 `b49d3145363cda29a8c05026c485c5292f33a70ada724672df58f68c7ca2999b`이다. 커밋에 들어간 PNG와 Windows 패키지의 ASAR 안에서 추출한 PNG가 바이트 단위로 일치했다. Edge에서 32칸 모두 그림이 있고, 각 동작이 지정한 행의 네 칸을 순서대로 재생하는지 확인했다. [새 위젯 캡처](widget-fox-notice.png)

외부 이미지 생성 도구에 전달할 기준 그림 프롬프트와 상태별 프롬프트 8개를 검사했다. 구형 로봇을 입력해 각 프롬프트에 같은 캐릭터 설명, 4열·1행 배치, 해당 동작의 네 단계가 담기며 대기와 기다리기의 표현이 다른지 확인했다. 기준 그림, 수정한 설명, 기다리기 프롬프트의 복사 결과는 화면에 표시된 원문과 일치했다.

Windows Script Host로 저장소 안에 `Amatta.lnk`를 생성했다. Windows 셸에서 속성을 다시 읽어 실행 대상이 `wscript.exe`, 인수가 현재 저장소의 `Amatta.wsf`, 아이콘이 `src/main/amatta.ico`의 첫 번째 리소스인지 확인했다. 로컬 경로를 담는 바로가기는 각 PC에서 생성한다.

병합 전 Edge 개인용 대시보드에서 A 세션의 알림을 띄운 뒤 합성 수집기를 재시작하고 B 세션만 다시 연결했다. 이전 알림을 누르면 A를 찾을 수 없다는 안내가 보였고 B로 들어온 승인 요청의 미열람 점은 그대로였다. 전체 보기에서 B 상세를 열자 점이 사라졌다. 이 검증은 브라우저 알림의 클릭 콜백을 사용한다.

Windows 설치 EXE에서 추출한 파일 86개의 SHA-256이 패키징 출력과 모두 일치했다. 짧은 사용자 경로(`~1`)와 한글·공백을 포함한 폴더에서 앱을 열어 대시보드와 위젯이 수집기 상태를 표시하는지 확인했다. 수정 전에는 같은 로컬 파일의 물결표가 URL에서 다르게 표기되어 첫 화면이 연결 대기에 머물렀다. Windows CI에서도 물결표·공백·한글이 들어간 경로에서 배포본을 실행한다.

### 세션 상태 배지 · 2026-12-01

Windows Edge에서 합성 세션의 승인·입력 요청, 응답 종료 신호, 작업 중, 세션 종료를 표시했다. 밝은 테마와 어두운 테마에서 배지의 배경·테두리·글자가 기본 테마 색을 사용하고 상태에 맞는 점 색이 적용되는지 검사했다. 800×600 창에서도 상태 이름과 점이 배지 안에 들어갔다. [사이드바 캡처](session-status-badges.png)

## 3단계 알림·트레이·상단 위젯

2026-11-30 KST Windows에서 같은 세션 저장소와 실제 루프백 수집기를 검증했다. 인증된 `GET /notification-events` 구독 뒤에 발생한 합성 Hook만 알림 정책에 전달됐다. 이전 턴, 하위 작업, 중복 전달과 구독 전 이력은 배너 후보에서 제외됐다. 같은 턴의 별도 승인 요청 두 건은 모두 수신했다. 일시 정지와 유형 설정, 수집기 재연결, 구형 수집기의 알림 미지원 표시, 앱이 시작한 수집기만 종료하는 동작을 테스트했다. 실제 CLI 신호의 근거는 0단계 실수신 기록이다.

엄격한 타입 검사와 프로덕션 빌드, `node --test` 31건, 실제 전달기·수집기의 합성 Hook 8종·47건이 통과했다. Windows Edge 158.0.4370.45에서 `npm.cmd run verify:desktop -- --renderer-only`로 대시보드와 320×48 위젯을 열었다. 위젯에 수집기 미연결은 미확인, 빈 목록은 0개로 표시됐다. 합성 세션 세 개에서는 관측 중 2개·확인 필요 1개였고, 종료 세션만 보이는 필터를 적용한 상태에서 위젯을 클릭하자 같은 경로의 두 세션 중 해당 승인 요청 세션 상세가 열렸다. 전체 일시 정지·종료 신호·상세 요약 설정도 재실행 후 유지됐다. 검증 호스트는 실제 preload를 로드하고 Electron의 IPC만 대체했다. [위젯 렌더링 캡처](desktop-widget.png)

네이티브 코드의 단위 테스트에서는 Electron 객체를 대체해 트레이 메뉴, 알림 전송 실패, 배너 클릭 대상과 설정 동기화를 검사했다. `electron.exe --version`도 이 PC의 Windows 앱 제어 정책에서 차단됐다. 실제 Windows 알림 배너·알림 센터 클릭, 시스템 트레이 조작, 다른 앱 위에 위젯이 유지되는지, 단일 인스턴스 잠금과 로그오프 동작은 **미검증**이다. 배너 전송에는 Windows 알림 설정과 등록된 앱 바로 가기 조건도 적용된다. [Electron Windows 알림 조건](https://www.electronjs.org/docs/latest/tutorial/notifications#windows)

네이티브 실행이 허용된 PC에서 `npm.cmd run verify:desktop`으로 두 창의 격리, 위젯의 always-on-top 설정 및 클릭, 닫은 대시보드의 재표시와 재실행을 검사할 수 있다. OS 표시를 확인할 때는 다음을 실제 화면에서 대조한다.

1. `npm.cmd start` 후 다른 앱을 앞으로 가져온다. 주 디스플레이 상단의 위젯과 Windows 트레이 아이콘을 확인한다. 앱을 다시 실행해 기존 창이 앞으로 오는지도 확인한다.
2. 연동된 두 세션에서 각각 종료 신호와 승인 요청을 발생시킨다. 배너 제목 `Amatta`, 본문의 프로젝트명과 이벤트, 클릭 후 열린 세션을 대조한다. 승인 요청의 대기·해소는 미확인으로 남아야 한다.
3. 창을 닫고 새 신호를 보낸다. 트레이에서 알림 일시 정지를 켜면 세션 상태와 위젯은 갱신되고 OS 배너는 멈춘다. 위젯 표시를 바꿔 재시작 후 설정이 유지되는지 확인한다.
4. 트레이에서 **Amatta 종료**를 선택한다. 앱이 시작한 수집기의 연결 파일은 제거되고, 별도 터미널에서 먼저 시작한 수집기는 계속 동작해야 한다.

### 캐릭터형 위젯

2026-11-30 KST에 타입 검사와 프로덕션 빌드, 단위 테스트 34건을 통과했다. Windows Edge 158.0.4370.45에서 같은 화면 번들과 preload, 실제 루프백 수집기를 사용해 다음 항목을 확인했다.

- 심플형(320×48)에서 캐릭터형(100×88)으로 바꾸면 투명한 바탕에 기본 여우와 확인 필요 배지가 표시됐다. 위젯 클릭으로 해당 세션이 열렸다. [화면 캡처](desktop-widget-character.png)
- 기존 승인 기록이 있는 세션에서 모양을 바꿨을 때 캐릭터가 정지해 있었다. 실제 전달기로 새 합성 `PermissionRequest`와 `Stop`을 보내 서로 다른 동작이 재생된 뒤 정지하는 것을 확인했다. 동작 줄이기를 에뮬레이션했을 때는 새 신호가 도착해도 애니메이션이 재생되지 않았다.
- 생성한 픽셀 캐릭터가 두 모드를 오가도 보존됐다. 기본 여우로 복원한 후 파일 선택기에서 256×128 PNG를 가져오자 128×64로 표시됐다. 새로 실행한 화면에서도 캐릭터 모드와 같은 이미지가 유지됐다.

같은 Windows Edge 환경에서 100×88 위젯을 CSS 픽셀 1:1로 캡처했다. 높이 72px로 렌더링한 기본 여우의 귀·눈·꼬리와 확인 필요 배지를 두 배경에서 구분할 수 있었다. [밝은 배경](widget-character-light.png) · [어두운 배경](widget-character-dark.png)

이미지 생성 프롬프트를 펼쳐 기본 여우와 직접 입력한 흰 족제비 설명을 각각 복사했다. 실제 preload를 통해 전달된 두 문자열이 줄바꿈까지 미리보기와 일치하는지 클립보드 쓰기 대역으로 확인했다. 빌드와 단위 테스트 35건이 통과했다.

이 PC에서는 Windows 앱 제어 정책이 Electron 실행을 차단했다. 다른 앱 위에서의 실제 투명 합성과 모드 전환 시 네이티브 창 크기 변경은 Electron 실행이 허용된 Windows에서 확인해야 한다.

### 반복 모션과 세션 열람 · 2026-11-30

2026-12-03 추가 검증. Windows Electron 대시보드에서 같은 경로의 두 합성 세션에 승인 요청과 종료 신호를 각각 보냈다. 두 세션에 파란 점이 나타났고, 한 세션의 상세를 열자 그 세션의 점만 사라졌다. 두 세션의 상태 배지는 유지됐다. Edge 개인용 대시보드에서도 다른 세션을 보고 있는 동안 종료 알림의 점이 나타나고, 해당 상세를 열면 사라지는 것을 확인했다.

Windows Edge 158.0.4370.45에서 합성 Hook을 실제 전달기와 수집기에 보내 기본 호흡(4초), 요청 동작(두 번 점프 후 2초 휴식), 종료 동작(한 번 끄덕인 뒤 2초 휴식)이 각각 두 번째 주기까지 재생되는 것을 확인했다.

승인 요청이 있는 세션 A와 종료 신호를 받은 세션 B를 열어 둔 상태에서 다른 세션 상세를 봤을 때 A의 동작이 계속됐다. 위젯으로 A를 열자 B의 동작으로 바뀌었고 B까지 확인하자 기본 호흡으로 돌아갔다. 브라우저에서 숨김 상태를 모사한 상세는 새 알림을 열람 처리하지 않았다. 동작 줄이기에서는 기본·알림 애니메이션 모두 정지했고, 전체 일시 정지와 유형별 해제로 해당 반복을 멈출 수 있었다.

타입 검사와 빌드, 단위 테스트 40건, 루프백 합성 Hook 8종·47건이 통과했다. 단위 테스트에는 지연된 열람 처리, 세션·신호 종류 분리, 수집기 재시작이 포함된다. 실제 Electron 창의 Windows 포커스 전환은 미검증이다.

### 캐릭터 프레임 · 2026-12-01

Windows Edge 158.0.4370.45에서 기본 여우의 대기·요청·응답 종료 애니메이션을 확인했다. 72×72 CSS 픽셀 표시 영역에 위젯 스타일을 적용하고 각 프레임의 재생 시점에서 시트의 열 위치를 대조했다. 세 동작 모두 여섯 프레임이 순서대로 표시됐다. 아래 미리보기에는 이 화면을 두 배 배율로 캡처해 대기 4초, 요청 2.68초, 응답 종료 2.56초 순서로 담았다. [여우 동작 미리보기](widget-fox-poses.gif)

이전 버전이 생성한 고양이·토끼·개구리의 여섯 배색을 픽셀 단위로 대조했다. 18종 모두 원래 종과 배색을 인식했고 대기·요청·종료용 시트의 세 행이 서로 달랐다. 한 픽셀을 수정한 PNG는 사용자 이미지로 분류됐다.

프로덕션 빌드와 단위 테스트 77건이 통과했다. Edge 렌더러에서 요청과 응답 종료의 별 색을 구분하고, 세 별의 밝기가 시차를 두고 변하는 것을 확인했다. 동작 줄이기에서는 별과 펫이 멈췄다. 말풍선은 152×116 DIP 안에서 펫과 겹치지 않았다. [별빛 애니메이션](widget-notification-stars.gif) · [Windows Electron 승인 요청 화면](widget-pet-bubble.png)

Windows Electron에서 두 위젯 모드에 포인터 입력을 보내 실제 창의 이동과 작업 영역 경계 처리를 확인했다. 검증 중에는 전역 마우스를 움직이지 않고 테스트 좌표를 메인 프로세스에 공급했다. Windows 배율 125%에서 작업 영역의 오른쪽 아래에 창을 생성하면 높이가 119 DIP로 보정되는 현상을 재현했고, 생성 직후 경계를 다시 적용해 152×116 DIP를 유지하도록 했다.

Windows Electron 45.5에서 라이트·다크·시스템 선택 순서, 두 창의 테마 전환 및 다크 말풍선을 확인했다. 앱을 다시 실행했을 때 다크 선택과 위젯 좌표·크기가 복원됐다. Edge 검증 호스트에서 시스템 색상을 변경하자 시스템을 선택한 대시보드와 위젯이 함께 전환됐다. [다크 테마 설정](desktop-settings-dark.png)

### 작업 중 위젯과 간략한 알림 · 2026-12-01

Windows Electron에서 합성 세션을 띄워 심플형과 캐릭터형 모두 작업 중 문구의 점이 0.4초마다 0개, 1개, 2개, 3개로 늘었다가 처음으로 돌아가는지 확인했다. 네 단계에서 문구의 위치와 너비가 같았고 동작 줄이기에서는 점 세 개가 고정됐다.

Windows Electron의 격리 프로필에서 합성 Hook으로 작업을 시작했다. 1.2초 주기의 작업 중 동작에서 여섯 프레임이 순서대로 재생됐고, 동작 줄이기에서는 말풍선이 보인 채 동작이 멈췄다. 새 요청이 있으면 요청 동작을 우선했고, 작업·미열람 알림이 모두 사라지면 대기 동작으로 돌아갔다. 가져온 한 장짜리 그림은 작업 중에도 정지 상태였다.

개발용 Electron에서 제목 `Amatta`, 본문 `합성 · Amatta · 승인 요청`인 Windows 알림 한 건의 표시 이벤트를 확인했다. 단위 테스트에서는 실제 이벤트에 합성 표지가 붙지 않고, 상세 요약 설정에 따라 도구와 턴 정보가 추가되며, 클릭 대상에는 원래 세션 ID가 유지되는지 검사했다.

Windows Electron에서 합성 승인 요청을 보낸 뒤 같은 세션의 후속 도구 활동을 전달했다. 대시보드의 **확인 필요**가 1개에서 0개로 바뀌면 상세를 열지 않아도 펫의 노란 별이 사라지고 **작업 중** 자세로 바뀌었다. 세션별 알림 보존과 지연된 조회를 포함한 전체 단위 테스트 85건이 통과했다. 이 검증은 위젯 표시 전환을 다루며 실제 터미널에서 사용자가 선택한 승인 결과는 미확인이다.

Windows Electron에서 미열람 합성 종료 신호 한 건만 남긴 뒤 펫을 눌러 세션 상세를 열었다. 대시보드는 종료 신호를 유지했고 펫은 대기 자세로 돌아가 말풍선을 숨겼다. 단위 테스트에서는 같은 시점에 다른 세션에 승인·입력 요청이 남으면 해당 세션이 위젯의 클릭 대상이 되는 것도 확인했다.

Windows Electron에서 합성 Hook을 보내 세션 배지와 상세 카드의 문구·색을 확인했다. 승인·입력 요청은 짧은 이름으로 표시됐고, 다크 테마에서 요청과 종료 신호가 함께 있을 때 상단 요약과 심플형 위젯의 숫자는 노란색이었다. 라이트 테마에서 종료 신호만 남으면 두 숫자와 해당 세션 배지가 초록색으로 바뀌었다. 구형 수집기 문구 변환과 펫의 요청 종류별 표시를 포함한 단위 테스트 87건이 통과했다.

### Windows 로그인 시 자동 시작 · 2026-12-01

Windows에서 개발용 Electron 45.5를 임시 프로필과 로그인 실행 인수로 시작했다. 대시보드와 이전에 숨긴 위젯이 표시되지 않는 동안 앱 소유 수집기가 합성 Hook을 받았다. 같은 프로필을 수동으로 다시 실행하자 기존 대시보드에 해당 세션이 표시됐다. Edge 검증 호스트에서는 설정 스위치를 켜고 끌 때 preload를 통해 상태가 반영됐다.

설치본·개발본 등록 인수와 Windows 비활성 상태, 등록 실패 처리는 Electron API 대역으로 검사했다. 전체 단위 테스트 82건, Windows x64 설치 파일 빌드와 배포 리소스 검증이 통과했다. 실제 사용자 계정의 시작 프로그램 등록, 로그아웃 후 재로그인, 설치 제거 시 등록 해제는 미검증이다.

### 개인용 설치와 여우 동작 · 2026-12-02

Windows x64에서 위젯 브랜치로 NSIS 설치 파일을 다시 만들고 현재 사용자에게 설치했다. 시작 메뉴에서 대시보드를 열고, 설치된 `app.asar`의 SHA-256이 배포 폴더와 같은지 대조했다. 설치 폴더의 Hook 도구로 임시 프로젝트 설정 병합·합성 수신·원복을 확인했다. 실제 Codex 세 프로젝트의 결과는 이 문서의 Hook 지원표에 있다.

같은 날 대기 여우를 교체한 빌드에서는 설치 후 시작 메뉴 실행이 차단됐다. 실제 계정의 바로가기 대상과 알림 식별자는 검증을 통과했다. 사용자가 11:04 KST에 시작 메뉴에서 실행한 두 시도 모두 CodeIntegrity 이벤트 `3077`에 기록됐다. 대상은 설치된 `Amatta.exe`, 정책 이름은 `VerifiedAndReputableDesktop`이었다. 실행 파일의 Authenticode 상태는 `NotSigned`였고 사용자·컴퓨터 인증서 저장소에서 개인 키가 있는 유효한 코드 서명 인증서는 0개였다. 해당 빌드의 Windows CI에서는 패키징한 대시보드와 위젯 검증을 통과했다. 이 PC에서 서명된 설치본을 열어 확인하는 작업은 남아 있다.

설치본을 제거한 뒤 같은 PC의 사용자 계정에서 소스 폴더의 `npm.cmd start`로 실행했을 때는 Electron이 제목이 Amatta인 네이티브 창을 열었다. 개인 설정에서 승인·입력·응답 종료 알림이 켜져 있었고 수집기에서 세션 한 개를 확인했다. 별도 임시 프로필과 합성 수집기에서 Codex 전달기에 `Stop`을 보내 Windows 알림 경로도 측정했다. 전달기를 호출한 시점부터 Electron이 시스템 알림을 요청하기까지 151ms, 알림의 `show` 이벤트까지 166ms가 걸렸다(1회). 사용자 화면에서 배너를 보거나 클릭한 시각은 측정하지 않았다.

`Amatta.cmd`는 빌드 후 CMD의 `start`로 Electron을 별도 실행하도록 변경했다. Windows에서 타입 검사와 빌드가 통과했고, 빌드를 실패시킨 경우 실행기가 키 입력을 기다린 뒤 종료 코드 1을 반환했다. 임시 프로필로 실제 앱을 여는 검증에서는 16:15 KST에 스마트 앱 컨트롤이 이 저장소의 `node_modules\electron\dist\electron.exe` 실행을 차단했다(CodeIntegrity 이벤트 `3077`, 정책 `VerifiedAndReputableDesktop`). 이 실행 파일의 Authenticode 상태는 `NotSigned`였다. CMD 종료 후 대시보드와 수집기가 계속 동작하는지는 미검증이다.

선택적인 로컬 브라우저 모드는 Windows Edge에서 임시 수집기와 합성 Codex 세션 두 개로 확인했다. 새로고침 후 재연결, 세션 상세, 종료 신호와 다른 세션의 작업 중 표시, 읽기 전용 API의 인증과 요청 출처 검사를 통과했다.

사용자가 한 세션의 종료 말풍선이 다른 세션의 작업 상태를 가린다고 보고했다. 실제 수집 기록에는 세 세션이 각각 남아 있었다. 별도 프로필의 설치본에서는 두 합성 세션을 작업 중으로 만든 뒤 한 세션에만 종료 신호를 보냈다. 새 위젯은 종료 신호와 `작업 중 1개`를 함께 표시했다. 같은 구성에서 승인·입력·종료 표시, 펫의 프레임 전환과 사용자 이미지 복원, 동작 줄이기를 검사했다. 5분과 2분의 시간 경계, 새 턴과 다른 세션의 승인 구분은 제어된 시각을 사용한 단위 테스트로 확인했다.

Windows Edge 렌더러 검증에서 최종 말풍선의 종료 신호·동시 작업 수, 입력 말풍선 색상 구분, 수집기 연결 점의 2초 애니메이션, 미연결·동작 줄이기에서의 정지를 확인했다. [실제 렌더러 캡처](widget-parallel-work.png)

#### 개발용 Electron이 열렸다가 다시 차단된 경위

| 시각(KST) | Windows와 npm에서 확인한 내용 |
| --- | --- |
| 12월 1일 16:01·16:19 | CMD가 이 저장소의 `electron.exe`를 실행할 때 이미 이벤트 `3077`이 발생했다. 파일 경로, 전체 파일 SHA-256과 정책 해시가 다음 날 차단 때와 같다. |
| 12월 2일 15:22~15:29 | 15:22:48에 저장소의 `npm start`가 시작됐다. 15:29:00에는 Defender 진단 로그에 같은 절대 경로의 Electron 프로세스가 기록됐다. |
| 15:54:06·16:15:27 | 앞의 npm 실행이 끝나기 전, Node와 CMD를 통한 새 실행이 각각 차단됐다. 해당 파일의 `3118`에는 Defender가 클라우드를 호출했고 유효한 신뢰 캐시가 없었다고 기록됐다. 연관된 `3089`의 서명 수는 0이다. |
| 16:42:35~16:43:05 | 15:22에 시작한 npm 로그가 종료 코드 0으로 끝났다. 12초 뒤인 16:42:47부터 같은 파일의 새 실행이 세 번 차단됐다. 세 건의 `3118`에는 새 클라우드 호출이 기록되지 않았다. |
| 12월 3일 09:24:10 | `Amatta.cmd`로 타입 검사와 빌드를 마친 뒤, `cmd.exe`가 Electron을 시작할 때 같은 정책의 `3077`이 발생했다. 수집기 연결 파일은 생성되지 않았다. |
| 09:26:04 | 전날 성공했던 `npm.cmd start`를 최소화한 CMD에서 실행했다. 타입 검사와 빌드는 성공했고, `node.exe`가 같은 Electron을 시작할 때 `3077`이 발생했다. npm은 종료 코드 1로 끝났다. 두 실행 모두 `3089`의 서명 수는 0이고 `3118`에는 클라우드 호출이 기록됐다. |

12월 1일에 받은 Electron 45.5.0 ZIP은 로컬 패키지의 체크섬과 일치했다. ZIP 안의 `electron.exe`, 현재 파일, 이틀간의 차단 이벤트에 기록된 전체 파일 SHA-256은 모두 `231ab12bb3b6dbe647855f969d282920a8544968510f6274311ba06da406a63d`다. 같은 정책은 11월 13일에도 활성 상태로 기록됐다. 15:22:30에 Defender 클라우드 보고 요청 한 건이 HTTP 500으로 실패했으나 그 요청을 해당 파일에 연결하는 기록은 없었다. 보관된 로그로는 15:22 실행의 개별 허용 사유까지 확인할 수 없다. [Microsoft의 App Control 이벤트 설명](https://learn.microsoft.com/en-us/windows/security/application-security/application-control/app-control-for-business/operations/event-id-explanations)

12월 3일에는 로컬 ZIP의 SHA-256을 Electron 프로젝트가 공개한 Windows x64 ZIP의 값(`20155c8b8aa5b1f575f3757bdf21490e0bac2f19a65a26ce9ba99bcf9f2c69bd`)과도 대조했다. 두 값이 일치하고 ZIP 안의 실행 파일도 현재 파일과 일치한다. [Electron 45.5.0 공식 배포 파일과 체크섬](https://github.com/electron/electron/releases/expanded_assets/v45.5.0)

15:22 실행의 허용 사유를 별도로 조사했다. Defender의 HTTP 500 요청은 15:22:29.192에 시작해 15:22:30.712에 끝났다. npm이 시작되기 약 18초 전이며 해당 요청에는 Electron 경로나 해시가 기록되지 않았다. Windows BAM에도 이 저장소의 실행 파일이 16:42:35.053에 기록되어 npm 종료 시각과 일치한다. BAM은 스마트 앱 컨트롤의 허용 사유를 제공하지 않는다.

15:20~15:32 구간에 CodeIntegrity 운영 로그와 AppLocker 실행 파일 로그의 이벤트는 각각 0건이었다. 조사 시점에 선택적 성공 로그(`3090`)와 CodeIntegrity 상세 로그(`3088`이 기록될 수 있는 채널)는 꺼져 있었다. 보관된 Defender 추적 파일도 대조했다. Windows 도구가 읽은 15:22:20~15:23:10 이벤트 125건에서 해당 실행 파일에 연결되는 판정을 식별하지 못했다. 차단을 별도로 확인한 15:53:56~15:54:10의 166건에서도 같은 방법으로 Electron을 식별할 수 없었다. 따라서 추적 파일에서 검색되지 않았다는 사실로 검사 생략이나 캐시 재사용을 판정할 수 없다. [Microsoft의 정책 평가 및 성공 로그 설명](https://learn.microsoft.com/en-us/windows/security/application-security/application-control/app-control-for-business/operations/event-id-explanations#diagnostic-events-for-intelligent-security-graph-isg-and-managed-installer-mi)

#### 앱 기능을 모두 제외한 대조 실행 · 2026-12-03

일반 사용자 권한에서 같은 PowerShell 프로세스가 같은 `electron.exe`를 인수 `.`로 두 번 실행했다. 작업 폴더만 바꿨다. 첫 번째 폴더에는 Amatta 코드를 포함하지 않고, 첫 줄에서 진입 확인 파일을 쓴 뒤 종료하는 임시 앱을 뒀다. 두 번째는 타입 검사와 빌드를 통과한 실제 Amatta 저장소였다.

| 대상 | 차단 시각(KST) | 관측 결과 |
| --- | --- | --- |
| 기능 없는 임시 앱 | 09:58:59 | Windows가 프로세스 생성 요청에 오류 `4551`을 반환했다. 진입 확인 파일도 생성되지 않았다. |
| 원래 Amatta | 09:59:11 | 같은 오류로 프로세스가 생성되지 않았다. |

두 이벤트 `3077`에는 같은 파일 해시와 정책 `VerifiedAndReputableDesktop`이 기록됐다. 개발용 `electron.exe`와 패키징된 `release/win-unpacked/Amatta.exe`의 매니페스트는 모두 `asInvoker`, `uiAccess=false`였다. 터미널 전환은 상세 버튼을 눌렀을 때 실행하고, 로그인 자동 시작은 설정을 변경할 때 현재 사용자 항목에 쓴다. 두 기능을 포함한 앱 코드가 실행되기 전에 이번 차단이 발생했다.

### 기존 터미널 창 전환 · 2026-12-02

Windows Terminal의 테스트 창 하나에 같은 디렉터리의 PowerShell 탭 두 개를 열고, 서로 다른 합성 UUID를 Codex 0.172.0의 축약 제목 형식으로 표시했다. 격리된 Electron 대시보드에서 첫 번째 세션의 목록 바로가기를 실제로 클릭하자 Windows Terminal이 전면에 오고 첫 탭이 선택됐다. 창을 최소화한 뒤 두 번째 세션 상세의 **터미널로 이동**을 클릭해 창 복원, 전면 창 핸들 및 두 번째 탭 선택을 확인했다. 이 검증은 실제 Windows 창과 합성 세션을 사용했다. 독립 콘솔 호스트와 분할 패널 선택은 이 실험 범위 밖이다.

목록 바로가기를 제거한 뒤 Windows Edge에서 두 합성 세션을 번갈아 선택했다. 화면 너비 1280px와 800px에서 세션명과 도구가 왼쪽에 있고 상세 버튼의 오른쪽 끝이 헤더와 일치했다. 긴 세션명에서도 버튼과 겹치지 않았고, 버튼을 누르면 선택한 세션 ID가 검증용 창 전환 함수에 전달됐다.

단위 테스트에서 다른 수집기 실행, 종료된 세션, 연결 실패, 합성 수집 모드, 잘못된 도구·이름 공간·ID를 거부하고 같은 폴더나 축약 ID 충돌을 구분하는지 확인했다. [세션과 창 전환 검증](../tests/terminal-focus.test.mjs)

### 같은 터미널에서 작업을 이어갈 때 · 2026-12-02

Windows Electron에서 합성 Codex Hook으로 두 세션을 실행했다. 한 세션의 승인 요청과 도구 실행 후 종료 말풍선을 열어 두고, 상세를 열지 않은 채 그 세션에 새 턴을 보냈다. 위젯이 종료 신호와 다른 세션의 작업 1개를 표시하던 상태에서 작업 중 2개로 바뀌었다.

| 채널·실행 조건 | 지원 범위와 근거 |
| --- | --- |
| Codex CLI 0.172.0, Windows, Hook + 로컬 App Server, 어댑터 0.1.0 | 일부 지원. 같은 부모 세션의 승인 대기와 실행 재개를 같은 연결에서 관측하면 다음 위젯 조회에서 작업 중으로 표시한다. 개별 승인·거절 결과, 공유 서버를 사용하지 않는 터미널 및 관측 중 연결이 끊긴 구간은 이 경로로 판정할 수 없다. |

격리한 실제 Codex 0.172.0 App Server에 로컬 테스트 모델로 3초 대기 명령을 보냈다. 테스트 클라이언트가 해당 명령을 한 번 허용했다. 옵서버는 `waitingOnApproval`에 이어 대기 플래그가 없는 `active`를 수신했고, 후속 Hook 없이 명령 종료 전에 작업 재개를 기록했다. 이 실험에서는 Hook 입력 두 건을 합성했고 승인 선택은 프로토콜 클라이언트로 제출했다. 평소 쓰는 터미널에서 키보드로 승인하는 전 과정은 별도로 확인해야 한다. 설치된 CLI 0.172.0에서 기존 공유 서버 0.173.0과의 읽기 전용 연결도 확인했다. [Codex 상태 알림](https://learn.chatgpt.com/docs/app-server#track-thread-status-changes) · [승인 Hook의 세션 ID와 실행 시점](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/hooks/src/events/permission_request.rs)

PR CI의 의존성 감사에서 빌드 도구의 `minimatch`와 `tar`가 보고됐다. `minimatch`를 11.0.10으로 올리고, `tar`는 두 소비자가 지원하는 7.x 중 해당 공지의 영향 범위에 들지 않는 7.5.21로 고정했다. 잠금 파일 변경 후 `npm audit --audit-level=moderate`에서 보고된 항목은 0건이었다. [minimatch 공지](https://github.com/advisories/GHSA-cf2h-pxjq-68xw) · [tar 공지](https://github.com/advisories/GHSA-25mm-r35j-6hgm)

### 펫·테마 변경 후 설치 파일 점검 · 2026-12-01

Windows x64에서 `npm.cmd run package:win`으로 만든 `Amatta-Setup-0.2.0-x64.exe`는 123,610,552바이트다. 이 파일의 SHA-256은 `028146BCC9E91B583B4F579DE0690F2B84D661351AD31FB27D5F337951E5CA7D`다. Authenticode 상태는 `NotSigned`이며, Microsoft Defender의 파일 지정 검사에서 위협 탐지는 0건이었다.

- **배포 구성** — 4,023바이트 여우 시트가 기본 빌드에서 인라인 처리되어 패키지의 별도 PNG 검사에 실패했다. 시트를 독립 PNG로 묶어 다시 빌드했다. 최종 NSIS에 담긴 실행 파일, `app.asar`, 외부 CLI 리소스 11개를 꺼내 `win-unpacked`의 대응 파일과 SHA-256이 일치함을 확인했다.
- **기능** — 단위 테스트 77건, Codex 합성 Hook 8종·47건, Claude Code와 Codex의 혼합 세션 검증이 통과했다. `verify:package`가 배포 파일의 두 Hook 관리자로 임시 프로젝트에 설정을 설치하고, 이벤트를 수신한 뒤 원래 설정을 복원했다.
- **의존성** — 같은 날 공식 npm 레지스트리를 대상으로 실행한 전체 `npm audit`와 `npm audit --omit=dev`에서 보고된 취약점은 각각 0건이다. 설치 파일의 Electron 45.5.0은 Chromium 156.0.8078.109를 포함한다. Chrome은 같은 계열의 .114에서 Critical 등급 CVE-2026-134401의 수정을 공지했다. 이 Electron 빌드에 별도 패치가 포함됐는지, Amatta가 영향을 받는지는 미확인이다. 외부 배포 전에 Electron의 수정 상태를 다시 확인한다. [Electron 45.5.0](https://releases.electronjs.org/release/v45.5.0) · [Google 보안 공지](https://chromereleases.googleblog.com/2026/11/extended-stable-update-for-desktop_01590513949.html)
- **권한 경계** — 루프백 수집기는 실행별 토큰을 요구하고, Electron은 격리된 렌더러와 창별 IPC 검사를 사용한다. 같은 Windows 계정에서 연결 파일을 읽을 수 있는 프로세스는 수집기에 접근할 수 있다. Hook 관리자는 기존 설정 내용을 임시 파일과 백업에 쓸 때 원본 NTFS 접근 제어 목록을 복제하지 않는다. 공유 폴더에서 파일에 별도로 제한한 읽기 권한이 있는 경우 자동 연동을 보류한다. [Hook 관리 코드](../scripts/shared/manage-hooks.mjs) · [Windows 파일 권한](https://learn.microsoft.com/en-us/windows/win32/fileio/file-security-and-access-rights)

### v1.0.0 Windows 릴리즈 후보 · 2026-12-04

Windows x64 빌드 10.0.26300, Node.js 24.18.0에서 Electron을 45.6.1로 갱신했다. 이 버전은 Chromium 156.0.8078.129를 포함한다. 12월 1일 점검에서 언급한 Chrome 보안 수정은 같은 계열의 156.0.8078.114에 반영됐다. 갱신한 잠금 파일의 npm 감사 결과는 0건이었다. [Electron 45.6.1 릴리즈 노트](https://releases.electronjs.org/release/v45.6.1) · [Chrome 보안 공지](https://chromereleases.googleblog.com/2026/11/extended-stable-update-for-desktop_01590513949.html)

단위 테스트 94건, Codex 합성 Hook 8종·47건, 두 도구의 합성 혼합 세션 검증이 통과했다. `npm.cmd run package:win`으로 만든 배포 폴더에서 두 Hook의 설치·수신·원복을 확인했고, `verify-dashboard.mjs --packaged`로 실제 대시보드와 위젯의 탐색, 알림 열람, 재실행 후 설정 복원을 확인했다. 로컬 설치 파일의 Authenticode 상태는 `NotSigned`였다. 실제 Windows 알림 센터 배너 클릭과 스마트 앱 컨트롤 적용 PC에서의 설치·실행 여부는 이 결과로 확정할 수 없다.

### EXE 설치 후 첫 프로젝트 연결 · 2026-12-05

Windows 시작 메뉴에서 실행한 Amatta 1.0.0의 수집기가 응답했지만 세션은 0개였다. 대상 프로젝트에는 `.codex/hooks.json`이 없었다. 설치 폴더의 `resources/cli/scripts/codex/manage-hooks.mjs`를 Node.js 24.7.0으로 실행한 뒤 Codex CLI 0.172.0의 `hooks/list`로 조회했다. 이 프로젝트의 Amatta 명령 8개가 모두 로드됐고 오류와 경고는 0건이었다. 등록 직후 8개 모두 `enabled=true`, `trustStatus=untrusted`였다. 실제 사용자가 신뢰를 선택하는 곳은 Codex 대화창의 `/hooks`다. 이벤트 상세의 `t`는 선택한 명령을 신뢰한다. [Codex 0.172.0의 Hook 검토 화면](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/tui/src/bottom_pane/hooks_browser_view.rs)

v1.0.0에 연결 안내를 추가한 로컬 빌드에서 빈 세션 화면의 **프로젝트 연결 방법**을 열었다. 패키징한 창에 표시된 Codex와 Claude Code 명령을 한글과 공백이 있는 임시 프로젝트의 PowerShell에서 각각 실행해 설정 파일 생성을 확인했다. 배포 리소스 검증에서는 별도 수집기로 합성 이벤트를 수신하고 연결을 해제해 원본 설정 복원을 확인했다. 단위 테스트 94건, 타입 검사, Windows x64 빌드, 패키징한 앱과 Edge 렌더러의 화면 검증이 통과했다. 이 점검에서 실제 프로젝트의 신뢰 후 첫 이벤트 수신은 미확인이다.

### Windows 패키징 의존성 재검증 · 2026-12-05

Windows x64와 Node.js 24.7.0에서 패키징 도구를 갱신한 뒤 `npm audit --audit-level=moderate` 결과는 0건이었다. 한글과 공백이 있는 출력 폴더에 `npm.cmd run package:win`으로 만든 `Amatta-Setup-1.0.0-x64.exe`의 제품 버전은 1.0.0이었다. 기존 연결 안내 빌드와 새 빌드의 `app.asar` 경로 63개가 모두 일치했다. `verify:package`는 새 배포 폴더에서 Codex·Claude Code Hook의 설치, 합성 이벤트 수신 및 설정 원복을 확인했다. [패키징 도구 선택](DECISIONS.md) · [Windows PR 검증 절차](../.github/workflows/windows-pr.yml)

## 4단계 Windows 설치 및 배포본 검증

Windows x64에서 Electron 45.5.0과 electron-builder 26.18.0으로 사용자별 NSIS 설치 파일 `Amatta-Setup-0.2.0-x64.exe`를 생성했다. 프로젝트 설정과 사용자 Codex 홈을 분리한 임시 설치 경로에 설치했을 때 시작 메뉴에 `Amatta.lnk`가 등록됐다. 이 파일은 코드 서명되지 않은 로컬 빌드다.

- `node scripts/verify-package.mjs <배포 또는 설치 폴더>`로 실행 파일, ASAR 안의 진입점·preload·화면 자산·아이콘·폰트를 확인했다. 첫 빌드에서는 실제 설치 폴더와 설치 전 배포 디렉터리의 ASAR가 바이트 단위로 일치했다.
- 동봉된 Hook 관리 도구로 임시 프로젝트 설정을 병합했다. 실제 PowerShell이 실행한 전달기가 합성 `Stop`을 패키지의 수집기에 보냈고, 상세 상태에서 현재 진행·대기는 모두 미확인이었다. 해제 후 UTF-8 BOM과 CRLF를 포함해 원본 설정이 복구됐다.
- 별도 테스트에서는 재설치, 경로 변경, 기존 수동 등록 항목, 사람이 수정한 항목 보존, 잘못된 JSON과 설치 작업 충돌을 확인했다. 기존 사용자의 실제 Hook 신뢰 상태는 변경하지 않았다.
- Windows 시작 메뉴의 실제 바로가기를 읽었다. 설치 직후에는 앱 ID가 등록됐고, 설치본을 임시 프로필로 한 번 실행한 뒤에는 바로가기 대상이 설치된 `Amatta.exe`를 가리켰다. 앱 ID `io.github.garlatonic.amatta`와 ToastActivatorCLSID `{AC3F809A-1632-4F29-855B-F882DE466EC1}`가 모두 일치했다.
- 개발용 Electron과 첫 빌드의 실제 설치본에서 같은 화면 검증을 각각 통과했다. 합성 세션 3개로 연결 복구, 세션 필터·상세, 상단 위젯 클릭, 캐릭터 생성·가져오기, 반복 모션과 열람 처리, 창을 숨긴 동안 수신한 신호, 재실행 시 설정 복원을 대조했다. 두 창의 sandbox와 IPC 격리, always-on-top 설정, 두 번째 실행으로 기존 창을 여는 동작, 내장 수집기의 시작·종료와 외부 수집기 유지도 확인했다.
- Windows 배율 175%에서 캐릭터 창에 지정한 최소·최대 크기는 모두 100×88 DIP였고, 실제 렌더러의 뷰포트는 101×89 CSS px였다. 네이티브 검증은 분수 배율의 반올림 오차를 1px까지 허용하고 지정한 최소·최대 크기는 정확히 대조한다.
- 검증 뒤 공식 제거 프로그램을 실행해 임시 설치의 실행 파일, 시작 메뉴 바로가기, 사용자별 제거 등록이 사라졌음을 확인했다. Windows 배너의 실제 표시·클릭, 트레이 메뉴의 마우스 조작과 로그오프 동작은 별도 미검증 항목이다.
- 최종 빌드는 ASAR에 렌더러 의존성 라이선스 문서 한 개를 추가했다. 첫 설치본과 대조해 기존 ASAR 파일의 내용이 모두 일치했고 최종 배포 디렉터리의 검증도 통과했다. 최종 설치 파일(123,612,353바이트, SHA-256 `0A1F204E4B774BA404CD1401D85CCD0EC0145A33F96D9EA736AF354F18B9F809`)은 이 PC의 Windows 앱 제어 정책이 실행을 차단해 재설치를 확인하지 못했다.

네이티브 화면 검증 명령은 `node scripts/verify-dashboard.mjs --packaged "<설치 경로>/Amatta.exe"`다. 개발 모드는 같은 명령에서 인수를 생략한다. 설치한 앱을 한 번 실행한 후 PowerShell에서 `./scripts/verify-installed-shortcut.ps1`을 실행하면 실제 시작 메뉴 바로가기의 대상 경로, 앱 ID, 알림 클릭 식별자를 읽을 수 있다. [Electron Windows 알림 조건](https://www.electronjs.org/docs/latest/tutorial/notifications#windows)

PR 보안 검토에서 설정·Hook 백업·빌드 의존성·Electron 패키지 옵션을 추가로 보완했다. 위의 설치와 해시는 보완 전 빌드의 기록이다. 갱신한 설치 파일의 해시와 검증 결과는 [2~4단계 보안 검토](SECURITY_REVIEW_PHASES_2_4.md)에 기록했다.

## 4단계 성능 측정

2026-11-30 KST, Windows x64 빌드 10.0.26300, 논리 프로세서 16개, Node.js 24.7.0에서 `node scripts/codex/measure.mjs`를 실행했다. 임시 연결 파일로 수집기를 시작하고 3초 동안 대기한 뒤 세 세션에 각각 네 턴의 `UserPromptSubmit`, `PermissionRequest`, `Stop`을 순서대로 보냈다. 각 Hook마다 별도 Node 전달기를 실행했고, 합성 이벤트 36건을 세션·턴·종류별로 수신 기록과 대조했다. [측정 스크립트](../scripts/codex/measure.mjs)

| 수집기 프로세스 측정 구간 | 경과 시간 | CPU 시간(사용자+시스템) | 코어 하나 기준 평균 CPU | 시작 → 종료 RSS |
| --- | ---: | ---: | ---: | ---: |
| 유휴 | 3,008.72ms | 0ms | 0.00% | 45.50 → 45.53MiB |
| 합성 Hook 36건 순차 처리 | 4,575.67ms | 48ms | 1.05% | 45.53 → 48.89MiB |

CPU는 Node의 `process.cpuUsage()` 차이를 실제 경과 시간으로 나눴다. 유휴 구간의 0ms는 이 표본에서 CPU 카운터 증가를 관측하지 못했다는 뜻이다. RSS는 각 구간의 양 끝에서 읽은 상주 메모리다. 수집기 프로세스에는 측정 코드와 수신 기록을 보관한 비용이 포함된다. 이벤트를 만드는 프로세스와 전달기는 별도로 실행했다.

| 같은 PC에서 측정한 이벤트 지연(36건) | p50 | p95 | 최대 |
| --- | ---: | ---: | ---: |
| 전달기 프로세스 실행 직전 → 수집기 수신 시각 | 122ms | 136ms | 151ms |
| 전달기 코드의 `forwardedAt` → 수집기의 `receivedAt` | 20ms | 33ms | 34ms |

지연은 같은 PC의 밀리초 시각 차이다. 백분위수는 오름차순 표본에서 `ceil(표본 수 × 비율)`번째 값을 취했다. 첫 구간에는 Node 시작과 모듈 로드가 포함된다. 실제 Codex가 Hook을 호출하기까지의 시간과 대시보드 갱신·Windows 배너 표시까지의 지연은 미측정이다.

같은 PC에서 `node scripts/codex/measure.mjs --desktop`으로 Electron 45.5.0 개발 실행의 대시보드와 기본 심플 위젯을 띄웠다. 임시 프로필에서 알림을 일시 정지한 뒤 내장 수집기로 합성 이벤트 36건을 보내고 세 세션의 턴·이벤트 기록을 모두 대조했다.

| Electron 앱 전체 측정 구간 | 경과 시간 | CPU 시간 | 코어 하나 기준 평균 CPU | 시작 → 종료 작업 집합 합계 |
| --- | ---: | ---: | ---: | ---: |
| 두 창을 띄운 채 유휴 | 3,021.67ms | 90.33ms | 2.99% | 567.43 → 569.06MiB |
| 합성 Hook 36건 순차 처리 | 5,026.97ms | 430.90ms | 8.57% | 569.06 → 604.19MiB |

Electron의 `app.getAppMetrics()`로 같은 다섯 프로세스(메인, GPU, 렌더러 둘, 유틸리티)의 누적 CPU 시간 차와 Windows 작업 집합을 합산했다. 작업 집합 합계에는 프로세스 간 공유 메모리가 중복될 수 있다. 위 수치는 해당 PC에서 짧게 측정한 한 번의 표본이다.

### 장시간 수집 이력 보관 검증

Windows x64, Node.js 24.7.0에서 같은 수집기와 세션으로 1만 턴을 진행했다. 매 턴마다 제출, 승인 요청, 종료 신호를 고유한 전달 ID로 생성했다. 합성 Hook은 Codex 어댑터를 거쳐 수집기의 실제 저장소에 입력했고, 각 지점에서 인증된 루프백 HTTP로 목록 요약과 선택 상세의 UTF-8 응답 크기를 측정했다. 재현 명령은 `node --expose-gc scripts/codex/measure-retention.mjs`다.

| 누적 턴 | 보관 턴 | 최근 활동 | 보관 요청 | 중복 판정 키 | 목록 요약 | 선택 상세 | GC 후 Node 힙 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000 | 51 | 30 | 51 | 1,024 | 2,364 B | 45,593 B | 8.09 MiB |
| 10,000 | 51 | 30 | 51 | 1,024 | 2,367 B | 45,728 B | 8.31 MiB |

현재 턴 1개와 과거 턴 50개를 유지했다. 순번 자릿수가 늘어 요약은 3바이트, 상세는 135바이트 증가했다. 힙은 각 지점에서 GC를 두 번 실행한 뒤 측정한 Node 프로세스의 사용량이다. 회귀 검사는 같은 보관 개수와 추가 9천 턴에서 힙 증가 4 MiB 이내를 검사한다. Electron 앱 전체의 작업 집합은 앞의 별도 측정에 기록했다.

- **지연 신호와 알림** — 매 턴의 정상 승인·종료 2만 건이 발송 후보가 됐다. 이후 실제 HTTP 알림 스트림을 구독한 채 정리된 첫 턴의 `Stop`과 `PermissionRequest`를 새 전달 ID로 전송했다. 현재 턴과 마지막 관측이 유지됐고, 스트림에서 처음 수신한 알림은 뒤이어 보낸 1만 번째 턴의 새 승인 요청이었다.
- **만료와 한도** — 단위 테스트에서 시계를 이동해 명시적 종료 후 24시간 만료, 64개 세션이 찼을 때의 교체, 만료나 교체 뒤 과거 제출·종료·승인 재전송을 검사했다. 요청이 128개를 넘었을 때 확정 대기를 보호하고, 턴이 없는 해소의 대상이 모호하면 미확인으로 유지하는 경우도 검사했다.
- **화면** — 같은 턴에 승인 신호 129건을 보냈다. 세션 상세에는 128건과 보관 한도 안내가 표시됐다. 다른 세션으로 이동하면 해당 세션의 기록을 표시했고 목록 응답에는 턴·요청 배열이나 열람 정보가 없었다. Windows Electron에서 창을 트레이로 숨기면 상세 조회가 차단됐고, 이후 도착한 승인 알림은 위젯으로 그 세션을 다시 열 때까지 유지됐다. Edge에서도 창 상태를 모사해 렌더러 동작을 검증했다.
- **앱 전체 메모리** — 최신 개발 빌드에서 Electron 5개 프로세스의 작업 집합 합계는 두 창을 연 채 약 3초간 유휴 상태에서 553.41 → 555.70 MiB, 이후 합성 Hook 36건을 처리하고 세 세션의 상세를 대조한 뒤 594.82 MiB였다. 이 짧은 실행과 표의 1만 턴 수집기 측정은 별도 실험이다.

이번 부하 검증에는 실제 Codex 대화나 장기간의 실사용 트래픽을 사용하지 않았다. [측정 스크립트](../scripts/codex/measure-retention.mjs) · [만료·재전달 회귀](../tests/session-retention.test.mjs)

## 5단계 Claude Code

Windows PowerShell, Node.js 24.7.0에서 Claude Code용 관찰 경로를 검증했다. 공식 명세에 따라 `prompt_id`와 `agent_id`가 제공된 관측에서만 해당 프롬프트와 하위 작업을 식별한다. `PermissionRequest`와 MCP `Elicitation`은 발생한 요청의 종류만 제공한다. 대기·해소를 단정할 수 없어 모두 미확인으로 표시한다. [Claude Code Hook 명세](https://code.claude.com/docs/en/hooks) · [설정 범위](https://code.claude.com/docs/en/settings)

| 검증 경로 | 이번 실행 결과 |
| --- | --- |
| 두 전달기 → 수집기 → 데스크톱 조회·알림 | 합성 Hook을 같은 폴더·같은 세션 ID의 두 CLI와 다른 폴더의 세션에 전달했다. 세션 3개를 구분하고 알림 4건에서 도구명·종류·순서를 대조했다. Claude 세션 종료 뒤 Codex의 종료 신호가 독립적으로 반영됐고 요청의 대기·해소 상태가 유지됐다. |
| 도구별 설정 관리 | 격리한 프로젝트에서 Claude 로컬 설정 병합, 반복 설치, 권한 규칙·다른 Hook 보존, 선택적 해제·원복을 검사했다. 전달 실패 시에도 표준 출력과 오류가 비고 종료 코드는 0이었다. |
| 도메인·Windows 화면·패키징 | 전체 테스트 72건 통과, 실패·건너뜀 0건. 실제 Electron 창에서 동일 ID의 Codex·Claude 세션을 도구 필터로 전환해 서로 다른 상세를 확인했다. Windows x64 패키지에서 두 도구의 동봉 전달기·관리자로 설치·전달·원복을 검사했다. 이때 입력은 합성 Hook이었다. |
| 이력 보관 | 세션 만료·정원 교체 뒤에도 다른 도구의 첫 종료 신호를 수락하고, 정리된 도구의 과거 신호 재전달은 억제했다. Codex 1천·1만 턴에서 모두 턴 51개, 활동 30건, 중복 키 1,024개가 남았다. |

재현 명령은 `node scripts/claude-code/verify.mjs`, `node scripts/codex/verify.mjs`, `node --test`다. [혼합 통합 검증기](../scripts/claude-code/verify.mjs) · [상태·혼합 세션 검증](../tests/claude-code-hooks.test.mjs)

**실제 CLI 확인 범위.** 이 Windows 환경의 PowerShell PATH와 표준 설치 경로에 Claude가 없어 Anthropic의 Windows x64 npm 패키지를 임시 폴더에 풀었다. 실행 파일은 `2.1.332 (Claude Code)`를 보고했다. 실험 전용 프로필의 `auth status --json`은 `loggedIn: false`였다. 전용 프로필과 두 임시 프로젝트의 실제 `.claude/settings.local.json`에 연동한 후, `--setting-sources local --init-only`로 CLI 세 개를 동시에 실행했다. 두 개는 같은 프로젝트에서, 한 개는 다른 프로젝트에서 실행했다. 서로 다른 원천 세션 ID 3개와 작업 경로 가명 2개를 확인했다. 세 세션 모두 시작(`startup`)과 종료를 한 번씩 수신했고 최종 상태는 `ended`였다. CLI에서 받은 턴 ID는 없었다. [비식별화한 실제 관측 예제](../tests/fixtures/observed-claude-init.jsonl) · [공식 CLI 옵션](https://code.claude.com/docs/en/cli-reference)

실제 Claude 실행 파일이 있는 Windows 환경에서 `node scripts/claude-code/verify-live.mjs <claude.exe 절대 경로>`로 초기화 실험을 재현한다. 검증기는 임시 프로필과 프로젝트만 생성하며 모델에 프롬프트를 보내지 않는다. [실수신 검증기](../scripts/claude-code/verify-live.mjs)

### 실제 Claude 터미널과 로컬 테스트 응답 대조 · 2026-11-30

Windows PowerShell에서 Claude Code 2.1.332의 대화형 터미널 두 개를 실행했다. 모델 응답은 Anthropic Messages API 형식의 루프백 서버가 정해진 텍스트와 도구 호출을 반환했다. 실제 CLI가 로컬 stdio MCP 서버와 통신하고 승인 카드와 입력 폼을 표시했다. Amatta는 프로젝트에 설치한 관찰 Hook으로 다음 두 턴을 실수신했다. 실제 계정의 인증 상태 조회는 로그인으로 표시됐으나 요청 시 자격 갱신에 실패해 Anthropic 서비스의 모델 응답은 확인하지 못했다.

같은 날 실서비스 검증을 위해 CLI를 다시 열었을 때 인증 상태는 로그아웃이었다. 사용자 요청으로 로그인 단계에서 실험을 보류하고 검증 창과 임시 프로젝트의 Claude Hook을 정리했다. Anthropic 서비스 응답은 미검증으로 유지한다.

| 터미널에서 수행한 동작 | 수집 순서 | Amatta에서 확인한 결과 |
| --- | --- | --- |
| A에서 MCP 프롬프트 `/amatta:choose`를 열고 색상 선택 폼에서 Esc로 취소 | `UserPromptSubmit → Elicitation → Stop` | 알림 스트림에 입력 요청과 종료 신호가 차례로 들어왔다. 취소 후 상세를 조회해 입력 요청의 대기·해소가 모두 `unknown`임을 확인했다. |
| B에서 `choose` 도구의 승인 카드에 한 번만 허용하고, 이어서 열린 색상 폼에 응답한 뒤 Accept 선택 | `UserPromptSubmit → PreToolUse → PermissionRequest → Elicitation → PostToolUse → Stop` | 알림 스트림에 승인 요청, 입력 요청, 종료 신호가 각각 한 번씩 들어왔다. 터미널에는 고정 응답 `AMATTA_VERIFY_DONE`이 표시됐다. 마지막 관측의 상태는 `attention=review`, `execution=unknown`이었다. |

이 실험에서 승인 카드와 대조한 대상은 사람의 동의를 매번 요구하는 로컬 MCP 도구 한 종류다. 입력·취소와 대조한 대상은 MCP 폼이다. 어댑터가 수집한 관측에는 각 요청을 사용자 결정에 연결할 해소 근거가 없다. 다른 승인 종류, URL 입력 모드, 다른 Hook이 작업을 계속시키는 `Stop`, 세션 재개·강제 종료는 미검증이다. [비식별 관측 예제](../tests/fixtures/observed-claude-tui.jsonl)

**Codex와의 동시 실행.** A와 B의 Claude 터미널을 열어 둔 상태에서 프로젝트 A의 Codex CLI 0.172.0에 짧은 응답을 요청했다. Codex는 실제 계정으로 `AMATTA-READY`를 표시했다. 같은 수집기가 17:51:33~17:51:36 KST에 Codex의 `SessionStart → UserPromptSubmit → Stop`을 받았다. Codex와 Claude A의 프로젝트 식별값은 같았고 Claude B의 값은 달랐다. 세 세션의 식별값은 모두 달랐다. 알림 스트림에서도 Claude B의 승인·입력·종료 다음에 Codex 종료 신호 한 건이 Codex 명의로 수신됐다. 두 도구가 같은 원천 ID를 쓰는 경우와 한 세션 종료 후 다른 세션의 상태 보존은 별도의 합성 회귀 테스트에서 확인했다.

두 Claude 턴의 비식별 관측 9건을 회귀 테스트에 추가했다. 각 Hook을 다시 처리해 실수신 당시의 상태와 비교하고, 폼을 취소한 턴과 승인 후 제출한 턴 모두 요청별 대기·해소가 미확인으로 남는지 검사한다. Windows에서 전체 테스트 73건이 모두 통과했고 혼합 통합 검증, 타입 검사, 프로덕션 빌드도 통과했다. [실수신 기록 재생 테스트](../tests/observed-hooks.test.mjs)

검증용 MCP 서버의 이름은 `amatta`이며, stdio 명령은 로컬 `node.exe`, 유일한 인수는 `scripts/claude-code/elicitation-probe.mjs`의 절대 경로다. 프로젝트 Hook을 연결한 대화형 CLI를 전용 MCP 설정으로 열고(`--strict-mcp-config --mcp-config <파일>`), 직접 폼을 열 때는 `/amatta:choose`를 사용한다. 도구 호출 경로는 `choose`의 권한 카드에서 한 번만 허용한 뒤 폼을 제출한다. 예제에는 두 턴의 Hook 이름과 수신 직후 상태만 담았다. 세션·턴에는 가명을 부여하고 입력값, 경로, 실제 ID는 제외했다. [검증용 MCP 서버](../scripts/claude-code/elicitation-probe.mjs) · [Claude Code의 도구 승인과 입력 폼](https://code.claude.com/docs/en/mcp) · [MCP 폼 규격](https://modelcontextprotocol.io/specification/2025-11-25/client/elicitation)
