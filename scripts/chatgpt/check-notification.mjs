import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const senderId = 'OpenAI.Codex_2p2nqsd0c76g0!App';
const senderKey = `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings\\${senderId}`;
const modeLabels = new Map([
  ['Unrestricted', 'Unrestricted (제한 없음)'],
  ['PriorityOnly', 'PriorityOnly (우선순위 알림만 표시)'],
  ['AlarmsOnly', 'AlarmsOnly (알람만 표시)'],
]);

// This Windows diagnostic value is a FILETIME. Only compare two samples from this test.
function lastNotification() {
  const reg = join(process.env.SystemRoot, 'System32', 'reg.exe');
  const query = spawnSync(reg, ['query', senderKey, '/v', 'LastNotificationAddedTime'], {
    encoding: 'utf8', timeout: 5000, windowsHide: true,
  });
  const value = query.status === 0 && /\bREG_QWORD\s+(0x[0-9a-f]+)\b/i.exec(query.stdout);
  if (!value) return null;
  const ticks = BigInt(value[1]);
  if (ticks === 0n) return null;
  const ms = Number(ticks / 10000n - 11644473600000n);
  return Number.isFinite(new Date(ms).getTime()) ? ms : null;
}

function displayTime(ms) {
  return ms === null ? '확인할 수 없음' : new Date(ms).toLocaleString('ko-KR');
}

function showDeliverySettings() {
  const powershell = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const command = `
    $manager = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType=WindowsRuntime]
    try { 'Sender=' + $manager::CreateToastNotifier('${senderId}').Setting } catch { 'Sender=' }
    try { 'Mode=' + $manager::GetDefault().NotificationMode } catch { 'Mode=' }
  `;
  const query = spawnSync(powershell, ['-NoProfile', '-NonInteractive', '-Command', command], {
    encoding: 'utf8', timeout: 5000, windowsHide: true,
  });
  const output = query.stdout ?? '';
  const sender = /^Sender=(\w+)/m.exec(output)?.[1];
  const mode = /^Mode=(\w+)/m.exec(output)?.[1];
  console.log('ChatGPT의 Windows 알림 권한 — ' + (sender ?? '확인할 수 없음'));
  console.log('Windows 알림 표시 모드 — ' + (modeLabels.get(mode) ?? mode ?? '확인할 수 없음'));
}

async function check() {
  if (process.platform !== 'win32') throw new Error('Windows PC에서 실행해 주세요.');
  const before = lastNotification();
  console.log('ChatGPT 일반 채팅 · Windows 알림 확인');
  console.log('현재 계정의 마지막 ChatGPT 알림 시각 — ' + displayTime(before));
  showDeliverySettings();
  if (process.argv.includes('--status')) return;

  const started = Date.now();
  console.log('\n1. ChatGPT 데스크톱 앱의 일반 채팅에 질문을 보내고 바로 이 창으로 돌아오세요.');
  console.log('2. 응답이 끝나면 Win + N을 눌러 방금 도착한 ChatGPT 알림을 확인하세요.');
  console.log('3. 이 창에 결과를 입력하고 Enter를 누르세요. 보임 Y / 안 보임 N / 판단 어려움 ?');
  const input = createInterface({ input: process.stdin, output: process.stdout });
  try {
    for await (const line of input) {
      const answer = line.trim().toUpperCase();
      if (!['Y', 'N', '?'].includes(answer)) {
        console.log('Y, N, ? 중 하나를 입력해 주세요.');
        continue;
      }
      const after = lastNotification();
      const labels = { Y: '새 ChatGPT 알림을 봄', N: '새 ChatGPT 알림을 보지 못함', '?': '판단 보류' };
      console.log('\n알림 센터에서 직접 확인한 결과 — ' + labels[answer]);
      console.log('확인 후 발신 기록 시각 — ' + displayTime(after));
      showDeliverySettings();
      if (after !== null && after >= started && (before === null || after > before)) {
        console.log('테스트 중 ChatGPT 발신 시각이 새로 기록됐습니다.');
      } else {
        console.log('발신 시각이 새로 기록됐는지는 확인되지 않았습니다.');
      }
      return;
    }
  } finally {
    input.close();
  }
  console.log('결과 입력 없이 확인을 종료했습니다.');
}

check().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
