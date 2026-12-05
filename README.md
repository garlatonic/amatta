# Amatta

한 터미널에서는 Codex가 코드를 고치고, 다른 터미널에서는 Claude Code가 승인을 요청합니다. **Amatta(아마따)**를 켜 두면 다른 창에서 일하다가도 어느 세션을 살펴봐야 할지 알 수 있어요. Windows 알림에 **“승인 요청이 왔어요.”**가 뜨면 눌러 보세요. 그 요청을 보낸 세션의 프로젝트와 최근 활동이 열립니다.

![합성 세션을 연결한 Amatta 대시보드. 왼쪽에서 프로젝트를 고르면 오른쪽에 해당 세션의 요청과 최근 활동이 보입니다.](docs/dashboard-session.png)

- **터미널 여러 개를 한눈에.** 같은 폴더에서 실행한 세션도 개별 항목으로 보입니다. 프로젝트 이름 옆의 보라색 점을 따라가면 아직 읽지 않은 알림을 찾을 수 있어요.
- **화면 한쪽에는 작은 여우.** 기본 여우는 작업 중에 노트북을 두드리고, 입력 요청이 오면 물음표를 띄웁니다. 옆의 말풍선을 눌러 해당 세션으로 이동하세요. 숫자만 보고 싶다면 심플형 위젯을 고를 수 있습니다.
- **평소 쓰던 터미널에서 계속.** 프로젝트에 Hook을 한 번 연결하면 CLI의 활동이 내 PC의 Amatta로 전달됩니다. 승인, 답변, 다음 지시는 평소처럼 터미널에 입력하세요.

![다른 세션이 작업하는 동안 응답 종료 신호를 띄운 여우 위젯](docs/widget-fox-notice.png)

## Windows 설치

1. 최신 공개 릴리스의 **Assets**에서 `Amatta-Setup-<버전>-x64.exe`를 내려받아 실행하세요. Windows x64용이며 현재 사용자 계정에 설치됩니다. [최신 Windows 설치본 다운로드](https://github.com/garlatonic/amatta/releases/latest)
2. 시작 메뉴에서 **Amatta**를 열고 왼쪽 아래의 **수집기 연결됨**을 확인하세요. 이 표시는 앱이 이벤트를 받을 준비가 됐다는 뜻입니다. 첫 이벤트를 받기 전까지는 **세션 0개**로 표시됩니다. 창이 열리지 않으면 [문제 해결](#문제가-생겼을-때)을 확인하세요.
3. Codex CLI나 Claude Code 세션을 보려면 Amatta를 켜 두고 아래에서 작업할 프로젝트를 연결하세요. EXE에는 연결 스크립트가 들어 있습니다.

**Amatta v1.0.1 Windows 설치본은 ChatGPT 데스크톱 앱의 일반 채팅 응답 완료 알림을 받을 수 없습니다.** Windows 알림을 허용한 상태에서도 일반 채팅의 새 알림이 관측되지 않았습니다. [Windows 실측 결과](docs/TECHNICAL_VALIDATION.md#chatgpt-windows-일반-채팅-재검증--2026-12-05) · [알림 시험 방법](#chatgpt-windows-알림-시험)

## 첫 프로젝트 연결하기

**EXE를 설치한 경우**, 파일 탐색기에서 **평소 Codex나 Claude Code로 작업하는 프로젝트 폴더**를 여세요. 주소창에 `powershell`을 입력하고 Enter를 누르면 그 폴더에서 PowerShell이 열립니다. `Get-Location`으로 현재 폴더를 확인할 수 있어요. 명령 프롬프트를 쓰신다면 [CMD 연결 안내](docs/PROJECT_SETUP.md)를 따르세요.

`node --version`을 실행해 **Node.js 22.12.0 이상**인지 확인하세요. `node`를 찾을 수 없거나 버전이 낮으면 Node.js를 설치한 뒤 해당 폴더에서 PowerShell을 다시 여세요. 평소 쓰는 CLI도 `codex --version` 또는 `claude --version`으로 확인할 수 있습니다.

아래 명령은 EXE의 기본 설치 위치를 사용합니다. Amatta의 빈 화면에 **프로젝트 연결 방법** 버튼이 보이면 거기서 이 PC의 경로가 들어간 명령을 복사할 수 있습니다.

### 프로젝트에 Codex Hook 연결

1. **프로젝트의 PowerShell**에 아래 한 줄을 붙여넣으세요. 이 명령은 설치 폴더의 도구를 사용해 현재 프로젝트의 `.codex\hooks.json`에 Amatta 항목을 등록합니다.

   ```powershell
   node "$env:LOCALAPPDATA\Programs\Amatta\resources\cli\scripts\codex\manage-hooks.mjs" install ".codex\hooks.json"
   ```

2. `Amatta Hook을 설치했습니다.` 또는 `변경할 항목이 없습니다.`가 뜨면 **같은 폴더에서 `codex`를 새로 실행**하세요. 프로젝트 신뢰 안내가 뜨면 경로를 확인하세요.
3. **Codex 대화창**에 `/hooks`를 입력하세요. Codex CLI 0.172.0에서는 방향키로 이벤트를 고르고 **Enter**로 상세를 엽니다. 이름이 `Unnamed hook`으로 표시될 수 있으니 **Source**가 이 프로젝트인지, **Command**가 설치 폴더의 `codex\forward-hook.mjs`를 가리키는지 확인하세요. 맞으면 **상세 화면에서 `t`**를 눌러 신뢰하세요. Amatta 항목 8개를 검토한 뒤 **Esc**로 대화창에 돌아오세요. [Codex 0.172.0의 Hook 검토 화면](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/tui/src/bottom_pane/hooks_browser_view.rs)
4. Codex에 `안녕`처럼 짧은 메시지를 보내세요. **Amatta → 세션 목록**에 그 프로젝트의 Codex 세션이 보이면 연결된 것입니다. 다른 프로젝트도 보고 싶을 때는 그 폴더에서 같은 과정을 한 번 진행하세요.

### 프로젝트에 Claude Code Hook 연결

Claude Code로 작업할 프로젝트의 PowerShell에서 아래 한 줄을 실행하세요. 기존 `.claude\settings.local.json`에 Amatta 항목이 추가됩니다.

```powershell
node "$env:LOCALAPPDATA\Programs\Amatta\resources\cli\scripts\claude-code\manage-hooks.mjs" install ".claude\settings.local.json"
```

설치 결과를 확인한 뒤 같은 폴더에서 `claude`를 새로 실행하세요. Claude Code의 프로젝트 신뢰 안내를 검토하고 **Claude Code 대화창**에서 `/hooks`로 `claude-code\forward-hook.mjs`가 등록됐는지 확인하세요. 메시지를 하나 보내고 Amatta 세션 목록에서 **Claude Code** 항목을 찾으세요.

Windows에서 Codex CLI 0.172.0과 Claude Code 2.1.332를 검증했습니다. 예를 들어 Claude Code의 MCP 입력 폼은 **입력 요청**으로 표시되며, Codex Hook에서 일반 질문으로 끝나는 답변은 **응답 종료 신호**로 표시됩니다. [검증 환경과 지원표](docs/TECHNICAL_VALIDATION.md)

## 개발 모드 시작

Amatta를 소스에서 실행할 때는 **Node.js 22.12.0 이상**을 준비하고 Amatta 저장소 폴더에서 다음 두 줄을 실행하세요. 통합 개발 브랜치는 `dev`입니다.

```powershell
npm.cmd ci
npm.cmd start
```

`npm.cmd ci`는 처음 받았거나 의존성이 바뀌었을 때 실행하면 됩니다. `npm.cmd start`는 앱을 빌드하고 대시보드와 로컬 수집기를 함께 엽니다. Electron을 처음 준비할 때는 네트워크 연결이 필요할 수 있어요.

프로젝트를 연결하려면 **Amatta 저장소 루트에서 별도 PowerShell을 열고** 아래 명령을 실행하세요. `C:\work\my-project`를 실제 작업 폴더로 바꾸세요.

```powershell
$scripts = (Resolve-Path .\scripts).Path
Set-Location -LiteralPath 'C:\work\my-project'
node "$scripts\codex\manage-hooks.mjs" install ".codex\hooks.json"
```

Claude Code를 쓰면 마지막 줄은 `node "$scripts\claude-code\manage-hooks.mjs" install ".claude\settings.local.json"`입니다. 이어서 해당 프로젝트에서 CLI를 새로 열고 위의 신뢰·첫 메시지 단계를 진행하세요.

| 다음에 열고 싶은 방식 | 실행 방법 |
| --- | --- |
| 터미널 창 없이 데스크톱 앱 열기 | `npm.cmd run shortcut:win`을 한 번 실행한 뒤 저장소에 생긴 Amatta 로고 바로가기를 더블클릭하세요. 폴더를 옮기면 같은 명령으로 갱신할 수 있습니다. `Amatta.wsf`를 직접 열어도 됩니다. |
| 브라우저 탭에서 세션과 여우 보기 | 저장소에서 `npm.cmd run personal`을 실행하고 **브라우저 알림 켜기**를 누르세요. 실행 터미널에서 Enter로 탭을 다시 열고 Ctrl+C로 끝낼 수 있습니다. |
| Windows 로그인과 함께 시작하기 | 데스크톱 앱의 **설정 → Windows 로그인 시 자동 시작**을 켜세요. 다음 로그인부터는 트레이의 **Amatta 열기**로 돌아올 수 있습니다. |

### ChatGPT Windows 알림 시험

1. **Amatta 저장소 폴더**에서 `npm.cmd run test:chatgpt`를 실행하세요. 현재 계정의 마지막 ChatGPT 알림 시각, 앱 알림 권한, Windows 알림 표시 모드가 나옵니다. 현재 상태만 보려면 `npm.cmd run test:chatgpt -- --status`를 사용하세요.
2. ChatGPT Windows 앱의 **일반 채팅**에 질문을 보내고 바로 다른 앱으로 전환하세요. 응답이 끝난 뒤 `Win + N`에서 방금 그 대화의 알림이 보였는지 확인하고 터미널에 결과를 입력하세요. 어느 대화의 알림인지 구분하기 어려우면 `?`를 입력하세요.

`Enabled`는 ChatGPT의 알림 권한입니다. Windows의 표시 모드가 `AlarmsOnly`이면 일반 배너가 억제되고, `Unrestricted`이면 이 표시 제한이 없습니다. 발신 시각은 같은 앱의 여러 대화가 공유합니다. Windows에 도착한 알림을 별도 검증 앱에서도 확인하는 방법은 기술 검증 기록에 있습니다. [Windows 알림 검증 기록](docs/TECHNICAL_VALIDATION.md#1단계-검증-도구와-재현-방법)

## 알림을 받고 작업으로 돌아가기

1. **배너를 눌러 세션을 여세요.** “승인 요청이 왔어요.”, “입력 요청이 왔어요.”, “응답 종료 신호가 왔어요.”처럼 한 문장이 뜹니다. 프로젝트와 요청 기록은 클릭한 세션에서 확인하세요. 응답 종료 신호는 CLI가 `Stop`을 보냈다는 뜻이므로 작업 결과는 터미널에서 확인해 주세요.
2. **배너를 놓쳤다면 세션 목록을 보세요.** 프로젝트 이름 옆의 보라색 점은 해당 세션의 새 알림입니다. 앞쪽 창에서 그 세션의 상세를 보면 점이 사라집니다. **확인 필요** 필터에는 요청이나 종료 신호가 남은 세션이 모이고, 상태 배지와 최근 수신 시각은 그대로 확인할 수 있어요.
3. **원래 터미널에서 이어가세요.** 데스크톱에서 연결된 Codex 세션을 열고 상세 오른쪽의 **터미널로 이동**을 누르세요. Codex의 `/title`에서 **Session ID**를 추가하고 Windows Terminal이 앱의 탭 제목 변경을 허용해야 합니다. 원하는 세션의 ID가 탭 제목에 유일하게 보이면 같은 프로젝트의 탭도 구분할 수 있어요.

창 상단의 화살표로 이전에 보던 세션·필터·설정을 오갈 수 있습니다. **보기**에서 사이드바를 접거나 위젯을 다시 띄우고, **도움말 → Amatta 사용 안내**에서 사용법을 확인하세요. 대시보드를 닫으면 트레이에서 계속 관찰합니다. 관찰을 마칠 때는 **파일 → Amatta 종료**를 선택하세요.

### 위젯과 알림을 내 방식대로

| 하고 싶은 일 | 어디에서 할 수 있나요? |
| --- | --- |
| 여우의 동작 살펴보기 | **설정 → 위젯 모양 → 캐릭터형 → 동작 미리보기**에서 여덟 동작을 골라 보세요. 화살표로 이동하고 Enter로 선택하거나 Esc로 닫을 수 있어요. 선택한 동작은 설정의 미리보기에만 적용됩니다. |
| 나만의 캐릭터 쓰기 | **캐릭터 생성**으로 픽셀 펫을 만들거나 **이미지 가져오기**로 PNG·JPG·WebP 한 장(최대 8MB)을 고르세요. 가져온 이미지는 정지 상태로 말풍선을 띄웁니다. |
| 동작별 그림 만들기 | **이미지 생성 프롬프트**에서 캐릭터를 설명하고 **기준 캐릭터 한 장**을 먼저 만드세요. 그 이미지를 생성 도구에 첨부한 뒤 원하는 동작을 고르고 **프롬프트 복사**를 누르세요. 동작마다 같은 크기의 네 프레임을 한 줄로 생성하고 중심과 바닥선이 일정한지 확인하세요. |
| 위젯 옮기기 | 위젯을 끌어 원하는 위치에 놓으세요. 다음 실행에도 위치를 기억합니다. 다른 모니터에 두고 왔다면 **보기 → 위젯 표시**로 주 화면 상단에 불러오세요. |
| 알림 종류와 테마 바꾸기 | **설정**에서 승인·입력·응답 종료 알림을 각각 켜거나 전체 알림을 일시 정지할 수 있습니다. **화면 테마**에서 시스템·라이트·다크 중 하나를 고르세요. |

기본 여우는 대기할 때 3.2초, 작업할 때 0.96초 주기로 움직입니다. 작업이 5분간 이어지면 몸을 웅크리고 졸고, 승인 신호가 2분 동안 그대로면 기다리는 동작을 보여줘요. Windows의 동작 줄이기를 켜면 해당 자세에서 멈춥니다. 같은 세션에서 다음 작업이 관측되면 이전 종료 말풍선이 사라지고, 다른 작업이 진행 중이면 그 세션 수도 함께 보여줍니다. [기본 여우의 여덟 동작](src/renderer/assets/fox-states.png)

## 소스에서 Windows 설치 파일 빌드

현재 사용자용 Windows x64 설치 파일을 만들려면 Amatta 저장소 루트에서 다음 명령을 실행하세요.

```powershell
npm.cmd ci
npm.cmd run package:win
npm.cmd run verify:package -- ./release/win-unpacked
```

`dev`의 v1.0.1을 빌드하면 `release\Amatta-Setup-1.0.1-x64.exe`가 생성됩니다.

## 프로젝트 연결 해제

EXE로 설치했다면 연결한 프로젝트의 루트에서 PowerShell을 열고 **설치한 도구의 줄만** 실행하세요. 관리 도구는 설치 기록을 기준으로 Amatta가 추가한 항목을 제거합니다.

```powershell
node "$env:LOCALAPPDATA\Programs\Amatta\resources\cli\scripts\codex\manage-hooks.mjs" uninstall ".codex\hooks.json"
node "$env:LOCALAPPDATA\Programs\Amatta\resources\cli\scripts\claude-code\manage-hooks.mjs" uninstall ".claude\settings.local.json"
```

소스 실행본은 [개발 모드 시작](#개발-모드-시작)의 등록 명령에서 `install`을 `uninstall`로 바꾸세요. 해제할 때까지 설정 파일 옆의 `.amatta-backups` 폴더와 `*.amatta-install.json`을 보관하세요. 수정된 Hook이 남았다는 안내를 받으면 CLI의 `/hooks`에서 확인해 주세요. 앱까지 제거하려면 연결한 각 프로젝트에서 해제한 뒤 **Amatta 종료 → Windows 설정 → 앱 → 설치된 앱 → Amatta** 순서로 제거하세요.

<details>
<summary>기존 Hook과 백업 파일 관리</summary>

관리 도구는 변경 전에 기존 설정을 백업합니다. 백업에는 원래 Hook 명령과 인자가 들어가며 백업 폴더 안에 전용 `.gitignore`가 생깁니다. 기존 설정에 비밀값이 있고 파일에 별도 읽기 제한을 걸었다면, 백업과 임시 파일이 상위 폴더 권한을 상속하는 점을 먼저 확인하세요.

등록된 전달 명령에는 PC별 절대 경로가 들어갑니다. 프로젝트를 공유할 때는 Claude의 `.claude/settings.local.json`과 설치 기록의 Git 제외 여부를 확인하세요. Codex 초기 버전의 백업이나 로컬 설치 기록은 필요에 따라 `.git/info/exclude`에 아래 패턴을 추가할 수 있습니다.

```gitignore
hooks.json.amatta-*.bak
hooks.json.amatta-install.json
hooks.json.amatta.lock
hooks.json.*.tmp
```

</details>

## 문제가 생겼을 때

| 보이는 증상 | 확인할 곳 |
| --- | --- |
| 개발용 앱의 작업표시줄에 예전 Electron 아이콘이 남음 | 트레이에서 **Amatta 종료**를 선택하고 `npm.cmd start`로 다시 여세요. 예전에 고정한 Electron 아이콘이 따로 남아 있다면 고정을 해제하고 실행 중인 Amatta 아이콘을 다시 고정하세요. |
| 수집기 연결됨 · 세션 0개 | Codex를 쓰는 프로젝트의 PowerShell에서 `Test-Path -LiteralPath '.codex\hooks.json'`을 실행하세요. `False`면 그 폴더에서 [연결 명령](#프로젝트에-codex-hook-연결)을 실행하세요. `True`면 같은 폴더에서 Codex를 새로 열고 프로젝트 신뢰와 `/hooks`의 Amatta 명령을 검토한 뒤 새 메시지를 보내세요. |
| `Cannot find module …manage-hooks.mjs` | 시작 메뉴의 Amatta 바로가기에서 **파일 위치 열기 → 바로가기 속성 → 대상**으로 `Amatta.exe`가 있는 폴더를 확인하세요. 연결 명령의 `$env:LOCALAPPDATA\Programs\Amatta`를 그 폴더 경로로 바꿔 프로젝트에서 다시 실행하세요. |
| Amatta나 Node.js를 옮긴 뒤 수신이 멈춤 | 프로젝트에서 현재 경로의 설치 명령을 다시 실행하고 `/hooks`에서 변경된 전달 명령을 검토하세요. |
| 알림 설정을 읽을 수 없음 | 손상된 `settings.json`을 따로 보관하고 정상 파일을 복원한 뒤 **설정 다시 읽기**를 누르세요. 위젯은 **보기 → 위젯 표시**로 다시 열 수 있습니다. |
| 대시보드에는 기록이 있는데 배너가 안 보임 | Amatta의 알림 종류 및 일시 정지 설정과 Windows 알림 설정을 확인하세요. 브라우저 모드에서는 탭을 열어 두고 사이트 알림 권한을 허용해야 합니다. |
| 설치본이나 Electron 창이 열리지 않음 | v1.0.1 설치본은 코드 서명이 없어 스마트 앱 컨트롤이 켜진 PC에서 차단될 수 있습니다. Windows 이벤트 뷰어의 **Microsoft → Windows → CodeIntegrity → Operational**에서 실행 시각의 이벤트 `3077`을 확인하세요. `VerifiedAndReputableDesktop`은 스마트 앱 컨트롤에 의한 차단을 뜻합니다. [개발용 Electron 차단 기록](docs/TECHNICAL_VALIDATION.md#개발용-electron이-열렸다가-다시-차단된-경위) |

## 수집기 실행

앱에서 시작하는 수집기는 `127.0.0.1`을 사용합니다. 수집기를 별도로 실행해 이벤트를 살펴보고 싶다면 Amatta 저장소의 PowerShell에서 아래 명령을 실행하세요.

```powershell
$collectorDir = Join-Path $env:LOCALAPPDATA 'Amatta'
New-Item -ItemType Directory -Force -Path $collectorDir | Out-Null
$connectionFile = Join-Path $collectorDir 'connection.json'
node .\src\main\collector.mjs $connectionFile live
```

기본 연결 파일은 `%LOCALAPPDATA%\Amatta\connection.json`입니다. 다른 파일을 쓰려면 Hook `install` 명령의 마지막 인수와 데스크톱 앱의 `AMATTA_CONNECTION_FILE` 환경 변수에 같은 절대 경로를 지정하세요. 별도로 시작한 수집기는 해당 창에서 `q`와 Enter로 종료합니다.

## 상태 확인

수집기 터미널에는 이벤트마다 JSON 한 줄이 출력됩니다. `state.session.statusText`에서 관측 상태를, `state.disposition`에서 현재 상태 반영(`applied`), 이력 반영(`historical`), 중복(`duplicate`) 여부를 확인할 수 있어요. 다른 PowerShell 창에서 세션 목록을 조회하려면 아래 명령을 사용하세요.

```powershell
$connectionFile = Join-Path $env:LOCALAPPDATA 'Amatta\connection.json'
$connection = Get-Content -LiteralPath $connectionFile -Raw -Encoding UTF8 | ConvertFrom-Json
$state = Invoke-RestMethod -Uri ("http://127.0.0.1:{0}/state" -f $connection.port) -Headers @{ Authorization = 'Bearer ' + $connection.token }
$state.sessions | Format-Table nativeSessionId, currentTurnId, statusText, freshness, lastObservedAt
```

수집기는 최대 64개 세션을 메모리에 보관하며 다음 실행은 빈 상태에서 시작합니다. `turns`에는 턴별 마지막 활동이, `requests`에는 개별 요청의 대기·해소 여부가 들어갑니다. `unknown`은 아직 확인할 근거가 부족하다는 뜻입니다. [보관 한도와 정리 기준](docs/TECHNICAL_VALIDATION.md#장시간-수집-이력-보관-검증)

## 검증

```powershell
npm.cmd test
node .\scripts\codex\verify.mjs
node .\scripts\claude-code\verify.mjs
npm.cmd run verify:desktop
npm.cmd run verify:desktop -- --renderer-only
```

단위 테스트는 상태 전이·알림·설정을, 각 CLI 전달기 검증은 합성 Hook과 로컬 수집기의 연결을 확인합니다. 데스크톱 검증은 임시 프로필로 Electron을 열고, `--renderer-only`는 Edge 또는 Chrome에서 같은 화면을 검사합니다. 실제 CLI에서 확인한 범위와 패키지·성능 측정 절차는 별도로 기록했습니다. [기술 검증 기록](docs/TECHNICAL_VALIDATION.md) · [프로젝트 계획](PROJECT_PLAN.md) · [설계 결정](docs/DECISIONS.md)
