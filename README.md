# Amatta

Amatta(아마따)는 여러 터미널의 코딩 CLI 세션을 관찰하는 Windows 데스크톱 앱이다. 대시보드에서 승인 요청과 최근 활동을 보고, 다른 창에서 작업할 때는 상단 위젯으로 확인이 필요한 세션 수를 볼 수 있다. Codex CLI와 Claude Code를 위한 Hook 전달기를 제공한다. 같은 폴더에서 실행한 두 도구는 세션 ID가 같아도 별도로 표시된다.

![Windows에서 대시보드 렌더러에 합성 Hook을 연결한 화면. 왼쪽은 세션 목록, 오른쪽은 승인 요청이 발생한 세션의 상세다.](docs/desktop-dashboard.png)

## Windows 설치

다른 프로젝트에서 Codex CLI나 Claude Code를 연결하려면 [프로젝트별 설치·연결 안내 (Windows CMD)](docs/PROJECT_SETUP.md)를 따른다.

Windows x64용 설치 파일은 저장소에서 다음과 같이 만든다.

```powershell
npm.cmd ci
npm.cmd run package:win
npm.cmd run verify:package -- ./release/win-unpacked
```

`release/Amatta-Setup-0.2.0-x64.exe`를 실행한 후 시작 메뉴에서 **Amatta**를 연다. 설치 대상은 현재 Windows 사용자이며 대시보드를 닫으면 트레이에서 계속 실행된다. 완전히 끝내려면 트레이의 **Amatta 종료**를 선택한다. 이 개발 빌드에는 코드 서명이 없다.

매번 직접 실행하는 대신 **설정 → Windows 로그인 시 자동 시작**을 한 번 켤 수 있다. 다음 로그인부터 Amatta가 트레이에서 관찰을 시작하고 위젯은 기존 표시 설정을 따른다. 대시보드는 트레이의 **Amatta 열기**로 연다. 자동 시작을 해제하려면 같은 스위치를 끈다. 소스에서 실행하는 경우에도 사용할 수 있으며, 등록한 저장소와 Electron 실행 파일을 같은 위치에 두어야 한다.

처음에는 Hook 연결 없이 **설정 → 위젯 모양 → 캐릭터형**에서 펫과 테마를 시연할 수 있다. 실제 세션 알림은 아래 절차로 프로젝트를 연결한 뒤 확인한다.

첫 연동에는 본인만 접근할 수 있는 테스트 프로젝트를 권장한다. 기존 Hook 설정에 비밀값을 저장했고 해당 파일만 별도로 읽기 권한을 제한했다면, 다른 Windows 계정도 읽을 수 있는 공유 폴더에서는 자동 연동을 보류한다. 설정 교체용 임시 파일과 백업이 상위 폴더 권한을 상속해 원본보다 많은 계정에 읽기를 허용할 수 있다.

### 프로젝트에 Codex Hook 연결

Hook 전달기는 Node.js를 사용한다. Windows PowerShell과 Node.js 24.7.0, Codex CLI 0.172.0에서 검증한 구성이다. **관찰할 프로젝트의 루트**에서 다음 명령을 실행한다.

```powershell
$hookManager = Join-Path $env:LOCALAPPDATA 'Programs/Amatta/resources/cli/scripts/codex/manage-hooks.mjs'
$hookFile = Join-Path (Get-Location) '.codex/hooks.json'
node $hookManager install $hookFile
```

저장소에서 개발 버전을 실행할 때는 `$hookManager`를 이 저장소의 `scripts/codex/manage-hooks.mjs` 절대 경로로 지정한다. 기본 연결 파일은 `%LOCALAPPDATA%/Amatta/connection.json`이다. 별도 수집기를 사용하면 `install` 명령의 마지막 인수로 그 연결 파일을 지정하고 앱에도 같은 `AMATTA_CONNECTION_FILE`을 설정한다.

**CMD에서 개발 버전을 쓰는 경우**에도 `npm.cmd start`는 앱과 수집기를 시작한다. **수집기 연결됨**인데 세션이 0개라면, 별도의 CMD 창에서 관찰할 프로젝트 폴더로 이동해 아래처럼 한 번 등록한다. 첫 번째 경로는 Amatta 소스를 둔 경로로 바꾼다. 등록한 Hook 명령은 PowerShell 문법을 사용한다.

```bat
node "C:\dev\amatta\scripts\codex\manage-hooks.mjs" install ".codex\hooks.json"
```

프로젝트에서 Codex를 열거나 재시작하고 `/hooks`에서 Amatta 전달 명령과 신뢰 상태를 확인한다. 검토한 Hook을 Codex에서 신뢰한 뒤 새 턴을 실행하면 대시보드에 세션이 나타난다. 종료 신호는 응답을 살펴볼 시점을, 승인 신호는 요청 발생을 알려 준다. 현재 승인 대기·해소 여부와 일반 질문의 입력 대기는 미확인으로 표시한다. [기능별 지원 범위](docs/TECHNICAL_VALIDATION.md)

**연동 해제**는 연결한 프로젝트마다 아래 명령으로 수행한다. 앱도 삭제하려면 Hook 해제 후 트레이에서 **Amatta 종료**를 선택하고 Windows **설정 → 앱 → 설치된 앱 → Amatta**에서 제거한다.

```powershell
node $hookManager uninstall $hookFile
```

관리 도구는 기존 설정을 변경하기 전에 `.codex/.amatta-backups/`에 원본을 보관한다. 백업에는 기존 Hook 명령과 인자가 들어가므로 도구가 이 폴더 안에 전용 `.gitignore`를 먼저 만든다. 백업 폴더와 `.codex/hooks.json.amatta-install.json`은 해제할 때까지 함께 보관한다. 해제 결과에 수정된 Hook이 표시되면 `/hooks`에서 해당 항목을 확인한다.

초기 버전은 백업을 `hooks.json` 옆에 만들었다. 그 버전을 사용했거나 컴퓨터별 설치 기록도 제외하려면 프로젝트의 `.git/info/exclude` 또는 `.gitignore`에 다음 패턴을 추가한다. `hooks.json` 자체를 버전 관리하는 프로젝트에서는 추가된 전달 명령에 컴퓨터별 절대 경로가 들어가는 점도 확인한다.

```gitignore
hooks.json.amatta-*.bak
hooks.json.amatta-install.json
hooks.json.amatta.lock
hooks.json.*.tmp
```

### 프로젝트에 Claude Code Hook 연결

관찰할 프로젝트 루트에서 로컬 설정에 Hook을 등록하고 같은 디렉터리에서 Claude Code를 시작한다. 구성은 `args`로 Node를 직접 실행하고 `onFailure: "continue"`를 지원하는 Claude Code 2.1.295 이상을 기준으로 한다. 개발 버전에서는 아래 `$claudeManager`를 저장소의 `scripts/claude-code/manage-hooks.mjs` 절대 경로로 지정한다. [공식 명령 Hook 필드](https://code.claude.com/docs/en/hooks#command-hook-fields)

```powershell
$claudeManager = Join-Path $env:LOCALAPPDATA 'Programs/Amatta/resources/cli/scripts/claude-code/manage-hooks.mjs'
$claudeFile = Join-Path (Get-Location) '.claude/settings.local.json'
node $claudeManager install $claudeFile
```

Claude Code에서 프로젝트 신뢰 여부를 직접 검토하고 `/hooks`에서 등록된 명령을 확인한다. 기존 세션에서 설정 변경이 반영되지 않으면 새 세션을 시작한다. 별도 수집기를 쓸 때는 Codex와 같은 연결 파일을 `install`의 마지막 인수로 지정한다. 두 도구의 세션이 수신되면 목록에서 도구별로 필터링할 수 있다. 설정 화면에서는 도구별 수신 기록과 감지 지원 범위를 확인할 수 있다. [공식 Hook 참조](https://code.claude.com/docs/en/hooks)

Claude Code 2.1.332에서 실제 세션 시작·종료를 확인했다. 대화형 터미널에서 MCP 도구의 승인 카드와 `PermissionRequest`, 입력 폼과 `Elicitation`, 응답 표시와 `Stop`을 대조했다. Amatta는 요청 발생과 응답 종료 신호를 표시하고, 요청의 현재 대기·해소는 미확인으로 둔다. 이 검증은 로컬에서 정해진 모델 응답을 반환한 조건에서 진행했다. [실제 터미널 검증 기록](docs/TECHNICAL_VALIDATION.md#5단계-claude-code)

연동 해제는 `node $claudeManager uninstall $claudeFile`로 수행한다. 관리 도구는 `.claude/.amatta-backups/`의 원본과 설치 기록으로 설정을 복구한다. `.claude/settings.local.json`과 `.claude/settings.local.json.amatta-*`은 로컬 컴퓨터 경로와 설정을 포함할 수 있으므로 Git 제외 여부를 확인한다. [Claude Code 로컬 설정](https://code.claude.com/docs/en/settings)

## 개발 모드 시작

다른 Windows PC에서 이어서 개발할 때는 작업 중인 브랜치를 먼저 연다. 5단계까지 통합한 브랜치는 `dev`다. 작업을 Git 번들(`.bundle`)로 옮겼다면 번들에서 작업 브랜치를 복제한 뒤 새 저장소 폴더에서 아래 절차를 따른다. 실제 세션을 연결할 때는 새 PC의 경로에서 해당 프로젝트의 Hook을 등록한다.

Windows PowerShell과 Node.js 24.7.0에서 검증했다. 저장소 루트에서 아래 순서로 실행한다.

1. PowerShell에서 처음 한 번 `npm.cmd ci`를 실행한다. Electron 45.5.0은 처음 실행할 때 Windows 바이너리를 준비하므로 캐시에 없는 환경에서는 이때 네트워크 연결이 필요하다.
2. `npm.cmd start`를 실행하면 빌드 후 Amatta가 열린다. 앱이 루프백 수집기를 시작하며, 같은 연결 파일을 사용하는 수집기가 이미 있으면 재사용한다. 기본 연결 파일은 `%LOCALAPPDATA%\Amatta\connection.json`이다.
3. 같은 연결 파일을 사용하는 프로젝트에서 신뢰한 Codex Hook이 실행되면 왼쪽 사이드바에 세션이 나타난다. **확인 필요**를 선택하면 요청 기록과 종료 신호를 검토할 수 있다.

사이드바에서 세션 이름 옆의 `방금`, `5분 전`, `2시간 전`, `3일 전`은 마지막 이벤트를 받은 뒤 지난 시간이다. 마우스를 올리거나 세션 상세를 열면 정확한 수신 시각을 볼 수 있다.

사이드바 상단의 **사이드바 접기**를 누르면 세션 목록이 접히면서 오른쪽 본문이 넓어진다. 왼쪽에 남은 아이콘으로 세션과 설정 사이를 오갈 수 있다. 다른 세션을 고르려면 왼쪽 맨 위의 **사이드바 열기**를 누른다. [사이드바 동작 미리보기](docs/desktop-sidebar.gif)

### 화면 테마

**설정 → 화면 테마**에서 **라이트**, **다크**, **시스템** 중 하나를 선택한다. 기본값인 **시스템**을 쓰면 Windows의 앱 모드를 바꿀 때 Amatta도 함께 바뀐다. 선택한 테마는 대시보드, 심플형 위젯, 캐릭터 말풍선에 바로 적용되고 앱을 다시 실행해도 유지된다. [다크 테마 화면](docs/desktop-settings-dark.png)

### 위젯·알림·트레이

![관측 중인 세션 2개, 확인 필요 1개를 표시한 위젯](docs/desktop-widget.png)

위젯은 처음에 화면 상단 중앙에 나타난다. 심플형 표시줄이나 펫을 마우스 왼쪽 버튼으로 누른 채 끌어서 놓으면 그 위치가 저장된다. 다시 실행해도 같은 모니터의 작업 영역 안에 나타난다. 트레이의 **상단 위젯 표시**로 숨기거나 다시 표시할 수 있다.

위젯이 보이지 않을 때는 대시보드의 **설정 → 위젯 모양 → 주 화면에 위젯 표시**를 누른다. 숨겨 둔 위젯이나 다른 모니터로 옮긴 펫이 주 모니터의 상단 중앙에 나타난다. 이후 다시 끌어서 원하는 곳에 놓을 수 있다.

위젯을 짧게 클릭하면 알림이 가리키는 세션을 연다. 알림이 없으면 확인할 세션, 최근 관측 중인 세션 순서로 열며, 세션이 없으면 대시보드를 연다.

**설정 → 위젯 모양 → 캐릭터형**을 선택하면 기본 여우가 나타난다. 승인·입력 요청이나 응답 종료 신호가 오면 펫 위에 작은 말풍선이 뜬다. **캐릭터 생성**을 누르면 고양이·토끼·개구리와 여섯 배색을 조합한 픽셀 펫이 로컬에서 만들어진다. **이미지 가져오기**에서는 직접 그리거나 생성 도구로 만든 PNG·JPG·WebP(최대 8MB)를 선택할 수 있다. 가져온 한 장짜리 그림에도 같은 알림 말풍선이 뜬다.

원하는 캐릭터를 이미지 생성 도구로 만들려면 **이미지 생성 프롬프트**를 펼친다. **캐릭터 설명**에 생김새를 적고 **프롬프트 복사**를 누른다. 복사한 문장을 이미지 생성 도구에 붙여 넣고, 완성된 PNG를 **이미지 가져오기**에서 선택한다.

기본 여우는 평소에 눈을 깜빡인다. 작업이 관측되면 여우가 꼬리를 흔들고 말풍선은 `작업중` → `작업중.` → `작업중..` → `작업중...` 순서로 0.4초마다 바뀐다. 심플형 위젯에서는 Amatta 이름 아래에 같은 애니메이션이 보인다. 여러 세션이 작업 중이면 뒤에 개수가 붙고, 동작 줄이기를 켜면 점 세 개가 고정된다. 작업 상태는 마지막으로 수신한 Hook을 기준으로 한다.

승인·입력 요청이 오면 작업 중 동작에 앞서 앞발을 흔들고 말풍선에 노란 별빛이 반짝인다. 응답 종료 신호에는 고개를 끄덕이며 초록 별빛이 반짝인다. 여우와 로컬에서 생성한 펫은 각 동작을 여섯 프레임으로 재생한다. 동작 줄이기를 켜면 문구와 정지 자세로 상태를 확인할 수 있다.

세션 목록에서는 상태 이름 왼쪽의 점으로 상태를 구분한다. 승인·입력 요청은 노란색, 응답 종료 신호는 초록색, 작업 중은 청록색, 그 외 상태는 회색이다. [세션 배지 미리보기](docs/session-status-badges.png)

상세 카드와 **확인 필요** 숫자에도 요청은 노란색, 종료 신호는 초록색으로 표시한다. 요청과 종료 신호가 함께 있으면 **확인 필요** 숫자는 노란색이다.

![기본 여우가 대기하다 앞발을 흔들고 고개를 끄덕이는 세 동작 미리보기](docs/widget-fox-poses.gif)

![작업 중 말풍선 아래에서 여우가 꼬리를 흔드는 모습](docs/widget-working.gif)

![노란 별빛의 승인 요청 말풍선과 초록 별빛의 응답 종료 말풍선](docs/widget-notification-stars.gif)

대기 동작은 4초 주기다. 알림 동작은 약 2초씩 쉬며 반복한다. 같은 세션에서 후속 활동이 관측돼 승인 요청 표시가 사라지면 펫도 앞발 흔들기를 멈춘다. 다른 요청이 남아 있으면 그 요청을 먼저 보여 주고, 이어서 미열람 종료 신호, 작업 중 동작, 대기 동작 순으로 표시한다. 펫을 누르면 해당 세션이 열리고 그 화면에서 본 알림의 반복을 멈춘다. Windows의 동작 줄이기를 켜면 펫과 별빛은 정지하고 말풍선은 계속 표시된다. 앱을 다시 열면 마지막 모양과 이미지가 복원된다.

세션 상세에서 응답 종료 신호를 읽으면 해당 말풍선이 사라진다. 펫의 숫자는 승인이나 입력 요청이 있는 세션 수다. 새 알림을 읽고 나면 남은 요청에 따라 `승인 요청`, `입력 요청`, 두 종류가 섞이면 `요청`을 표시한다. 다른 알림이나 요청이 없고 작업 중인 세션이 있으면 펫에 `작업중`이 뜬다.

**설정**에서 알림 종류, 전체 일시 정지, 상세 요약을 바꿀 수 있다. 알림 클릭은 해당 세션의 상세를 연다. 승인이나 답변은 원래 터미널에서 진행한다. 트레이에는 수집기와 알림 연결 상태도 표시된다.

Windows 알림 제목은 **Amatta**다. 본문에는 `Orchard · 승인 요청`처럼 프로젝트 폴더명과 이벤트가 표시된다. 폴더명을 알 수 없을 때는 CLI 이름을 쓴다. **알림 상세 요약**을 켜면 수집된 도구 이름과 짧은 턴 ID가 뒤에 붙는다. 화면 공유 중에 이 정보가 보이지 않게 하려면 **전체 알림 일시 정지**를 켠다.

시작할 때 알림 설정 파일을 읽을 수 없으면 알림을 보류하고 위젯을 숨긴다. 손상된 `settings.json`을 따로 보관하고 정상 파일을 복원한 뒤 **설정 다시 읽기**를 누른다. 위젯은 트레이에서 다시 표시할 수 있다.

대시보드의 **닫기**는 창을 숨기며 관찰을 계속한다. 트레이의 **Amatta 열기** 또는 앱 재실행으로 복귀한다. **Amatta 종료**는 위젯·트레이·알림 구독과 앱이 시작한 수집기를 종료한다. 별도 터미널에서 시작한 수집기는 해당 터미널에서 종료한다.

Windows 배너는 OS 알림 설정과 앱 등록 상태에 따라 표시된다. 설치 후 처음 실행하면 Amatta가 시작 메뉴 바로가기에 알림 클릭 식별자를 등록한다. [설치본 검증 기록](docs/TECHNICAL_VALIDATION.md#4단계-windows-설치-및-배포본-검증) · [Electron Windows 알림 조건](https://www.electronjs.org/docs/latest/tutorial/notifications#windows)

## 수집기 실행

수집기를 앱과 독립적으로 운영할 때 저장소 루트의 PowerShell에서 실행한다.

```powershell
$collectorDir = Join-Path $env:LOCALAPPDATA 'Amatta'
New-Item -ItemType Directory -Force -Path $collectorDir | Out-Null
$connectionFile = Join-Path $collectorDir 'connection.json'
node .\src\main\collector.mjs $connectionFile live
```

수집기는 사용자 디렉터리의 연결 파일에 임시 포트와 인증 토큰을 쓴다. Codex를 연동할 때는 같은 연결 파일을 가리키는 Hook을 설정하고 신뢰 여부를 검토한다. 기존 설정이 있는 프로젝트의 병합 방법, 테스트 프로젝트 설정, 연동 해제 절차는 [실환경 검증 절차](docs/TECHNICAL_VALIDATION.md#신뢰한-실제-cli에서-이어서-검증하는-방법)에 있다.

별도 연결 파일을 쓰는 경우 데스크톱용 PowerShell에서 `$env:AMATTA_CONNECTION_FILE`을 그 절대 경로로 설정한 후 창을 연다. 수집기와 연결되지 않으면 화면에서 원인을 확인할 수 있으며, 수집기를 시작하거나 연결 파일을 복구하면 자동으로 다시 조회한다. 1단계 버전의 수집기에 연결하면 프로젝트 가명과 턴별 마지막 관측이 표시된다.

## 상태 확인

수집기 터미널에는 이벤트마다 JSON 한 줄이 출력된다. `state.session.statusText`에서 **응답 종료 신호**, **승인 요청**, **입력 요청** 등의 상태를 확인할 수 있다. `state.disposition`은 현재 상태에 반영한 관측(`applied`), 이력으로 처리한 관측(`historical`), 중복(`duplicate`)을 구분한다.

다른 PowerShell 창에서 현재 상태를 조회할 수 있다.

```powershell
$connectionFile = Join-Path $env:LOCALAPPDATA 'Amatta\connection.json'
$connection = Get-Content -LiteralPath $connectionFile -Raw -Encoding UTF8 | ConvertFrom-Json
$state = Invoke-RestMethod -Uri ("http://127.0.0.1:{0}/state" -f $connection.port) -Headers @{ Authorization = 'Bearer ' + $connection.token }
$state.sessions | Format-Table nativeSessionId, currentTurnId, statusText, freshness, lastObservedAt
$state.sessions | ConvertTo-Json -Depth 10
```

`turns`에서 턴별 마지막 활동을, `requests`에서 개별 요청의 `waiting`과 `resolution`을 확인한다. 두 값의 `unknown`은 미확인을 뜻한다. `$state.capabilities`는 검증한 Codex 버전과 기능별 지원 범위를 제공한다. 수집기 창에 `q`와 Enter를 입력하면 종료된다. 다음 실행은 빈 상태에서 시작한다.

수집기는 메모리에 최대 64개 세션을 보관한다. 세션마다 현재 턴과 과거 턴·하위 에이전트 등의 관측 범위 50개, 최근 활동 30건, 요청 128건을 유지한다. 대시보드와 위젯은 목록 요약을 읽고, 대시보드에 열린 세션만 상세 이력을 조회한다. 이전 버전의 독립 수집기를 사용 중이라면 업데이트한 수집기를 다시 시작해야 새 한도가 적용된다.

상세의 **최근 기록만 표시**는 일부 과거 기록이 정리됐다는 뜻이다. **일부 요청 추적 제한**은 보관 한도 때문에 일부 요청의 대기·해소 여부를 확인할 수 없다는 뜻이다. 명시적 세션 종료를 관측하면 24시간 뒤 다음 수신이나 조회에서 해당 세션을 정리한다. 64개가 차면 종료된 세션을 먼저 정리하고, 모두 관측 중이면 기존 세션을 유지한 채 목록에 누락 안내를 표시한다. 등록할 수 없는 세션의 JSONL에는 `historical`과 `session: null`이 표시될 수 있다.

## 검증

```powershell
node --test
node .\scripts\codex\verify.mjs
node .\scripts\claude-code\verify.mjs
npm.cmd run verify:desktop
npm.cmd run verify:desktop -- --renderer-only
node ./scripts/verify-dashboard.mjs --packaged ./release/win-unpacked/Amatta.exe
node ./scripts/codex/measure.mjs
node --expose-gc ./scripts/codex/measure-retention.mjs
```

단위 테스트는 상태 전이와 실수신 기록 재생, 수집기 수명, 알림 정책·트레이 동작을 검사한다. 루프백 검증은 합성 Hook을 실제 전달기와 HTTP 수집기에 보낸다. 화면 검증의 기본 모드는 임시 프로필로 Electron을 연다. `--renderer-only`는 Windows Edge 또는 Chrome에서 같은 화면 번들과 테스트용 연결을 사용한다. 모두 Codex 로그인이나 Hook 설정 없이 실행할 수 있다.
