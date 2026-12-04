import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFile, readdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createNotificationPolicy } from '../src/domain/notification-policy.mjs';
import { isSessionIdentity, isSessionIdPart, sameSession } from '../src/domain/observation.mjs';
import { createDesktopCollector } from '../src/main/desktop-collector.mjs';
import { widgetSnapshot } from '../src/main/desktop-native.mjs';
import { readDesktopState, readSessionDetail, watchNotificationEvents } from '../src/main/desktop-state.mjs';
import { createWidgetReminders, observedPetPose, pruneWidgetReminders } from '../src/main/widget-reminders.mjs';

const buildDir = fileURLToPath(new URL('../dist-personal/', import.meta.url));
const mime = { '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const noticeSettings = { stop: true, input: true, approval: true, paused: false };
const hookManager = fileURLToPath(new URL('./codex/manage-hooks.mjs', import.meta.url));

export async function startPersonal(connectionFile, port = 43125) {
  const html = await readFile(join(buildDir, 'personal.html'));
  const assets = new Set(await readdir(join(buildDir, 'assets')));
  const token = randomBytes(32).toString('hex');
  const collector = createDesktopCollector(connectionFile);
  const decide = createNotificationPolicy();
  const reminders = createWidgetReminders();
  const notices = [];
  let cursor = 0;
  let feed = 'unavailable';
  let stopWatching;
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    const send = (status, body = '', type = 'text/plain; charset=utf-8') => {
      res.writeHead(status, { 'Content-Type': type }).end(body);
    };
    const host = '127.0.0.1:' + server.address().port;
    if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== 'http://' + host)) return send(403);
    try {
      const url = new URL(req.url, 'http://' + host);
      const acknowledge = url.pathname === '/api/acknowledge-notices';
      if (req.method !== (acknowledge ? 'POST' : 'GET')) return send(405);
      if (url.pathname === '/') return send(200, html, 'text/html; charset=utf-8');
      if (url.pathname.startsWith('/assets/')) {
        const name = url.pathname.slice('/assets/'.length);
        const type = mime[extname(name)];
        if (!type || !assets.has(name)) return send(404);
        return send(200, await readFile(join(buildDir, 'assets', name)), type);
      }
      if (!acknowledge && !['/api/state', '/api/session'].includes(url.pathname)) return send(404);
      if (req.headers.authorization !== 'Bearer ' + token) return send(401);
      const params = url.searchParams;
      let payload;
      if (url.pathname === '/api/state') {
        const captured = reminders.receipts();
        const state = await readDesktopState(connectionFile);
        pruneWidgetReminders(state, captured, reminders);
        const summary = widgetSnapshot(state);
        const target = summary.target && state.sessions.find(item => sameSession(item, summary.target));
        const type = target?.attention === 'review' ? 'stop' : summary.targetRequestType;
        const after = Number(params.get('after'));
        const recent = params.has('after') && Number.isSafeInteger(after) && after >= 0
          ? notices.filter(item => item.id > after && item.runId === state.runId) : [];
        payload = { state: reminders.dashboardState(state), pose: observedPetPose(summary, type, summary.target), workingCount: summary.workingCount,
          signalCount: type === 'stop' ? summary.attentionCount - summary.requestCount
            : type === 'approval' ? summary.approvalCount : summary.requestCount - summary.approvalCount,
          hookManager,
          feed, cursor, notices: recent };
      } else {
        const identity = Object.fromEntries(['toolId', 'sessionNamespace', 'nativeSessionId'].map(key => [key, params.get(key)]));
        const runId = params.get('runId');
        if (!isSessionIdentity(identity) || (runId !== null && !isSessionIdPart(runId))) return send(400);
        payload = acknowledge ? reminders.acknowledge(identity, params.getAll('id').map(Number))
          : await readSessionDetail(connectionFile, identity, runId, reminders.receipts());
      }
      send(200, JSON.stringify(payload), 'application/json');
    } catch {
      send(503, '잠시 후 다시 연결해 주세요.');
    }
  });
  try {
    server.listen(port, '127.0.0.1');
    await once(server, 'listening');
    await collector.start();
    stopWatching = watchNotificationEvents(connectionFile, event => {
      const notice = decide(event, noticeSettings);
      if (notice) {
        reminders.record(notice, event.runId, false);
        notices.push({ id: ++cursor, runId: event.runId, ...notice });
        if (notices.length > 64) notices.shift();
      }
    }, status => { feed = status; });
  } catch (error) {
    server.close();
    await collector.stop().catch(() => {});
    throw error;
  }
  return {
    url: 'http://127.0.0.1:' + server.address().port + '/#' + token,
    async close() {
      stopWatching();
      await new Promise(resolve => server.close(resolve));
      await collector.stop();
    },
  };
}

async function run() {
  const connectionFile = process.env.AMATTA_CONNECTION_FILE || join(process.env.LOCALAPPDATA, 'Amatta', 'connection.json');
  const app = await startPersonal(connectionFile);
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  function openBrowser() {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      "$ErrorActionPreference='Stop'; Start-Process -FilePath $env:AMATTA_BROWSER_URL"], {
      stdio: 'ignore', windowsHide: true, env: { ...process.env, AMATTA_BROWSER_URL: app.url },
    });
    const failed = () => console.error('기본 브라우저를 열 수 없어요. Windows 기본 브라우저를 확인하고 Enter를 눌러 주세요.');
    child.on('error', failed);
    child.on('exit', code => { if (code) failed(); });
  }
  console.log('Amatta 개인용 대시보드 · 이 창을 열어 두세요. 브라우저 다시 열기: Enter / 종료: Ctrl+C');
  openBrowser();
  terminal.on('line', openBrowser);
  const stop = () => terminal.close();
  terminal.once('SIGINT', stop);
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  await once(terminal, 'close');
  await app.close();
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  run().catch(error => {
    console.error(error.code === 'EADDRINUSE' ? '개인용 대시보드 포트가 사용 중이에요. 이미 열어 둔 Amatta 터미널에서 Enter를 누르세요.' : 'Amatta 시작 실패: ' + error.message);
    process.exitCode = 1;
  });
}
