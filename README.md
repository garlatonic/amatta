# Amatta

Amatta(아마따)는 여러 터미널의 AI 코딩 세션을 관찰하는 로컬 도구다. 1단계 코어는 Windows PowerShell에서 Codex Hook을 받아 세션·턴·요청 상태를 메모리에 보관한다. Node.js 24.7.0에서 검증했으며 외부 패키지 설치 없이 실행한다.

## 수집기 실행

저장소 루트의 PowerShell에서 실행한다.

```powershell
$collectorDir = Join-Path $env:LOCALAPPDATA 'Amatta'
New-Item -ItemType Directory -Force -Path $collectorDir | Out-Null
$connectionFile = Join-Path $collectorDir 'connection.json'
node .\src\main\collector.mjs $connectionFile live
```

수집기는 사용자 디렉터리의 연결 파일에 임시 포트와 인증 토큰을 쓴다. Codex를 연동할 때는 같은 연결 파일을 가리키는 Hook을 설정하고 신뢰 여부를 검토한다. 기존 설정이 있는 프로젝트의 병합 방법, 테스트 프로젝트 설정, 연동 해제 절차는 [실환경 검증 절차](docs/TECHNICAL_VALIDATION.md#신뢰한-실제-cli에서-이어서-검증하는-방법)에 있다.

## 상태 확인

수집기 터미널에는 이벤트마다 JSON 한 줄이 출력된다. `state.session.statusText`에서 **응답 종료 신호 · 현재 진행 여부 미확인** 또는 **승인 요청 발생 · 현재 대기 여부와 해소 여부 미확인** 등의 상태를 확인할 수 있다. `state.disposition`은 현재 상태에 반영한 관측(`applied`), 이력으로 처리한 관측(`historical`), 중복(`duplicate`)을 구분한다.

다른 PowerShell 창에서 현재 상태를 조회할 수 있다.

```powershell
$connectionFile = Join-Path $env:LOCALAPPDATA 'Amatta\connection.json'
$connection = Get-Content -LiteralPath $connectionFile -Raw -Encoding UTF8 | ConvertFrom-Json
$state = Invoke-RestMethod -Uri ("http://127.0.0.1:{0}/state" -f $connection.port) -Headers @{ Authorization = 'Bearer ' + $connection.token }
$state.sessions | Format-Table nativeSessionId, currentTurnId, statusText, freshness, lastObservedAt
$state.sessions | ConvertTo-Json -Depth 10
```

`turns`에서 턴별 마지막 활동을, `requests`에서 개별 요청의 `waiting`과 `resolution`을 확인한다. 두 값의 `unknown`은 미확인을 뜻한다. `$state.capabilities`는 검증한 Codex 버전과 기능별 지원 범위를 제공한다. 수집기 창에 `q`와 Enter를 입력하면 종료된다. 다음 실행은 빈 상태에서 시작한다.

## 검증

```powershell
node --test
node .\scripts\codex\verify.mjs
```

첫 명령은 상태 전이와 가명 처리한 0단계 실수신 기록의 재생을 검증한다. 둘째 명령은 합성 Hook을 기존 전달기와 HTTP 수집기에 보내 상태 조회까지 검사한다. 두 명령 모두 Codex 로그인이나 Hook 설정 없이 실행할 수 있다.
