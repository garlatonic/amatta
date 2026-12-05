# 다른 프로젝트에서 Amatta 사용하기

Amatta는 PC에서 한 번 켜 두고, 관찰할 프로젝트마다 Hook을 한 번 연결하세요. 아래 명령은 Windows **명령 프롬프트(CMD)** 기준입니다. [PowerShell로 연결하기](../README.md#첫-프로젝트-연결하기)

## 1. Amatta 실행하기

- **설치본**을 사용한다면 시작 메뉴에서 **Amatta**를 여세요. 직접 빌드한 Windows x64 설치 파일은 저장소의 `release` 폴더에 있습니다. [Windows 설치](../README.md#windows-설치)
- **소스에서 실행**하려면 Amatta 저장소 폴더에서 CMD를 열고 처음 한 번 `npm.cmd ci`를 실행한 뒤 `npm.cmd start`를 입력하세요. `npm.cmd run shortcut:win`을 실행하면 같은 폴더에 Amatta 로고 바로가기가 생깁니다. 다음부터는 바로가기를 더블클릭해 터미널 창 없이 여세요.
- **브라우저**에서 쓰려면 저장소에서 `npm.cmd run personal`을 실행하고 터미널을 열어 두세요. 브라우저 알림을 받으려면 탭에서 **브라우저 알림 켜기**를 선택하세요.

대시보드에 **수집기 연결됨**이 보이면 프로젝트를 연결할 준비가 된 상태예요. 설치본에서도 Hook은 이 PC의 Node.js로 실행되니, CMD의 `node --version`으로 22.12.0 이상인지 확인해 주세요.

## 2. 관찰할 프로젝트에 Codex 연결하기

1. 파일 탐색기에서 **Codex로 작업할 프로젝트의 최상위 폴더**를 여세요. 주소창에 `cmd`를 입력하고 Enter를 누르면 그 폴더에서 명령을 실행할 수 있습니다.
2. **EXE로 설치했다면** 같은 CMD에 아래 한 줄을 붙여넣으세요. 관리 도구는 현재 폴더의 `.codex\hooks.json`을 만들거나 기존 설정에 Amatta 항목을 추가합니다.

   ```bat
   node "%LOCALAPPDATA%\Programs\Amatta\resources\cli\scripts\codex\manage-hooks.mjs" install ".codex\hooks.json"
   ```

   소스·브라우저 모드에서는 명령의 `%LOCALAPPDATA%\Programs\Amatta\resources\cli\scripts`를 Amatta 저장소의 `scripts` 폴더 전체 경로로 바꾸세요. 이후의 Claude Code 등록 및 연결 해제 명령에도 같은 경로를 사용하세요.

3. `Amatta Hook을 설치했습니다.` 또는 `변경할 항목이 없습니다.`가 뜨면 같은 프로젝트 폴더에서 `codex`를 새로 실행하세요.
4. 프로젝트 신뢰를 묻는다면 경로를 확인하세요. **Codex 대화창**에 `/hooks`를 입력하고 프로젝트 출처의 Amatta 항목 8개를 검토하세요. Codex CLI 0.172.0에서는 **Enter**로 이벤트 상세를 열고, 명령이 `codex\forward-hook.mjs`를 가리키는지 확인한 뒤 **상세 화면에서 `t`**를 눌러 신뢰합니다. **Esc**로 돌아갈 수 있어요.
5. Codex에 메시지를 보내고 Amatta의 **세션 목록**에서 프로젝트를 찾아보세요. 이후에는 같은 프로젝트에서 평소처럼 `codex`를 실행하면 됩니다.

## Claude Code를 사용하는 프로젝트

대상 프로젝트의 CMD에서 아래 명령을 실행하세요. 두 CLI를 함께 쓰는 프로젝트라면 두 연결을 모두 등록할 수 있습니다.

```bat
node "%LOCALAPPDATA%\Programs\Amatta\resources\cli\scripts\claude-code\manage-hooks.mjs" install ".claude\settings.local.json"
```

설치 결과를 확인하고 같은 폴더에서 `claude`를 새로 실행하세요. Claude Code에서 프로젝트 신뢰 여부를 검토하고 `/hooks`에서 등록된 명령을 확인하세요. 새 메시지를 보내면 Amatta 세션 목록에 **Claude Code** 항목이 나타납니다.

## 알림 확인하기

“승인 요청이 왔어요.”라는 알림을 누르면 요청을 보낸 세션이 열립니다. 세션 목록에서 직접 찾을 땐 프로젝트 이름 옆의 **보라색 점**을 보세요. 상세에서 프로젝트와 최근 활동을 확인한 뒤 원래 터미널에서 응답하세요. [대시보드와 위젯 사용법](../README.md#알림을-받고-작업으로-돌아가기)

## 세션이 보이지 않을 때

| 증상 | 확인 방법 |
| --- | --- |
| 수집기 미연결 | Amatta를 실행하고 **수집기 연결됨**으로 바뀌는지 확인하세요. |
| 수집기 연결됨 · 세션 0개 | Hook을 등록한 폴더에서 CLI를 다시 열고 `/hooks`를 확인한 뒤 새 메시지를 보내세요. |
| `manage-hooks.mjs`를 찾을 수 없음 | 시작 메뉴의 Amatta 바로가기 속성에서 `Amatta.exe`의 위치를 확인하세요. 명령의 `%LOCALAPPDATA%\Programs\Amatta`를 실제 설치 폴더로 바꾸세요. |
| Amatta 폴더를 옮긴 뒤 수신이 멈춤 | 프로젝트마다 새 경로로 설치 명령을 다시 실행한 뒤 `/hooks`로 변경된 명령을 검토하세요. 로그인 자동 시작을 등록했다면 새 위치에서 다시 등록하세요. |

## 프로젝트 연결 해제하기

연결한 프로젝트 폴더에서 CMD를 열고 설치한 도구에 해당하는 줄만 실행하세요.

```bat
node "%LOCALAPPDATA%\Programs\Amatta\resources\cli\scripts\codex\manage-hooks.mjs" uninstall ".codex\hooks.json"
node "%LOCALAPPDATA%\Programs\Amatta\resources\cli\scripts\claude-code\manage-hooks.mjs" uninstall ".claude\settings.local.json"
```

관리 도구는 설치 기록을 확인해 Amatta가 추가한 항목을 제거합니다. 기존 Hook과 직접 수정한 항목은 보존됩니다. 해제할 때까지 설정 파일 옆의 `.amatta-backups` 폴더와 `*.amatta-install.json`을 보관하세요.
