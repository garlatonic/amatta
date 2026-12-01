# 다른 프로젝트에서 Amatta 사용하기

**Amatta는 PC에서 한 번만 실행하고, 관찰할 프로젝트마다 Hook을 한 번 등록한다.** Hook은 Codex CLI나 Claude Code에서 발생한 이벤트를 실행 중인 Amatta에 알려 준다. 이미 Amatta가 켜져 있다면 2단계부터 시작한다.

아래 명령은 Windows **명령 프롬프트(CMD)** 기준이다. PowerShell용 명령은 [README의 Windows 설치 안내](../README.md#windows-설치)에 있다.

## 1. Amatta 실행하기

- **설치본을 쓰는 경우** — 처음 한 번 `Amatta-Setup-0.2.0-x64.exe`를 실행한 뒤 시작 메뉴에서 **Amatta**를 연다. 설치 파일을 직접 빌드하면 Amatta 저장소의 `release` 폴더에 만들어진다.
- **소스에서 쓰는 경우** — Amatta 저장소 폴더에서 CMD를 열고 처음 한 번 `npm.cmd ci`를 실행한다. 이후에는 이 폴더에서 `npm.cmd start`로 앱을 켜고 해당 창을 열어 둔다.

대시보드에 **수집기 연결됨**이 보이면 앱이 준비됐다. 다음 단계의 Hook은 설치본을 사용해도 PC의 Node.js로 실행된다. CMD에서 `node --version`을 확인한다. 프로젝트의 최소 버전은 22.12.0이다.

Windows에 로그인할 때마다 켜 두려면 Amatta **설정 → Windows 로그인 시 자동 시작**을 켠다. 다음 로그인부터는 CMD를 열 필요가 없다. Amatta는 트레이에서 시작하고 위젯은 기존 표시 설정을 따른다. 대시보드는 트레이 아이콘을 눌러 연다. 소스 폴더를 옮길 때는 먼저 자동 시작을 끄고 새 위치에서 다시 켠다.

## 2. 관찰할 프로젝트에 Codex 연결하기

1. 파일 탐색기에서 **Codex로 작업할 프로젝트의 최상위 폴더**를 연다. 주소창에 `cmd`를 입력하고 Enter를 누른다. 이 창에서 아래 명령을 실행하면 해당 프로젝트에 `.codex\hooks.json`이 만들어지거나 기존 설정에 Amatta 항목이 추가된다.

2. **Amatta를 실행한 방식에 맞춰 아래 두 명령 중 하나**로 스크립트 위치를 지정한다. 이 변수는 현재 CMD 창에서만 사용한다.

   **설치본의 기본 경로**

   ```bat
   set "AMATTA_SCRIPTS=%LOCALAPPDATA%\Programs\Amatta\resources\cli\scripts"
   ```

   **소스에서 실행한 경우** (아래는 이 프로젝트의 예시 경로다. 다른 위치에 복제했다면 해당 경로로 바꾼다.)

   ```bat
   set "AMATTA_SCRIPTS=%USERPROFILE%\Desktop\@PSA\amatta\scripts"
   ```

3. 같은 창에서 Hook을 등록하고 Codex를 시작한다. 이미 열려 있던 Codex 세션에는 프로젝트를 다시 열어 설정을 반영한다.

   ```bat
   node "%AMATTA_SCRIPTS%\codex\manage-hooks.mjs" install ".codex\hooks.json"
   codex
   ```

4. **Codex 대화창**에 `/hooks`를 입력한다. 프로젝트 신뢰를 묻는 경우 경로를 검토한다. Amatta가 등록하는 Hook은 8종이다. 각 명령이 위에서 선택한 위치의 `codex\forward-hook.mjs`를 Node.js로 실행하는지 확인하고 해당 항목을 신뢰한다.

5. Codex에 메시지를 하나 보낸 뒤 Amatta의 **세션 목록**에서 프로젝트와 최근 활동을 확인한다. 다음부터는 Amatta를 켜 둔 채 이 프로젝트에서 평소처럼 `codex`를 실행하면 된다.

## Claude Code를 사용하는 프로젝트

대상 프로젝트의 CMD에서 위와 같이 `AMATTA_SCRIPTS`를 지정하고 다음 명령을 실행한다. Codex와 Claude Code를 모두 쓰는 프로젝트라면 두 연결을 함께 등록할 수 있다.

```bat
node "%AMATTA_SCRIPTS%\claude-code\manage-hooks.mjs" install ".claude\settings.local.json"
claude
```

Claude Code에서 프로젝트 신뢰를 검토하고 `/hooks`에서 등록된 명령을 확인한다. 새 메시지를 보낸 뒤 Amatta 세션 목록에서 **Claude Code** 세션을 확인한다.

## 세션이 보이지 않을 때

- **수집기 미연결** — 시작 메뉴나 Amatta 소스 폴더에서 앱을 실행해 **수집기 연결됨**을 먼저 확인한다.
- **수집기 연결됨 · 세션 0개** — Hook을 등록한 폴더와 CLI를 실행한 폴더가 같은지 확인한다. 해당 폴더에서 CLI를 다시 열고 `/hooks`의 등록·신뢰 상태를 확인한 뒤 새 메시지를 보낸다.
- **`manage-hooks.mjs`를 찾을 수 없다는 오류** — 현재 CMD에서 `echo %AMATTA_SCRIPTS%`로 경로를 확인한다. 새 창을 열었다면 2단계의 `set` 명령을 다시 실행한다.

## 프로젝트 연결 해제하기

연결한 프로젝트 폴더에서 CMD를 열고 2단계의 `AMATTA_SCRIPTS`를 다시 지정한다. 설치한 도구에 해당하는 줄만 실행한다.

```bat
node "%AMATTA_SCRIPTS%\codex\manage-hooks.mjs" uninstall ".codex\hooks.json"
node "%AMATTA_SCRIPTS%\claude-code\manage-hooks.mjs" uninstall ".claude\settings.local.json"
```

관리 도구는 설치 기록으로 Amatta가 추가한 항목을 찾아 제거한다. 기존 Hook과 직접 수정한 항목은 보존한다. 연결을 해제할 때까지 설정 옆의 `.amatta-backups` 폴더와 `*.amatta-install.json` 파일을 보관한다. 등록된 명령에는 이 PC의 절대 경로가 들어가므로 다른 PC에서는 그 PC의 경로로 등록한다.
