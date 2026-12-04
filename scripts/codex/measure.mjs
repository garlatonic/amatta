import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, rmdir, writeFile } from 'node:fs/promises';
import { availableParallelism, release, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { startCollector } from '../../src/main/collector.mjs';

const run = promisify(execFile);
const forwarder = fileURLToPath(new URL('forward-hook.mjs', import.meta.url));

// Run this workload in a separate process so launching a new Node process per
// hook does not inflate the collector's CPU and resident memory measurements.
async function sendHooks(connection) {
  const sent = [];
  for (let turn = 1; turn <= 4; turn++) {
    for (let session = 1; session <= 3; session++) {
      for (const kind of ['UserPromptSubmit', 'PermissionRequest', 'Stop']) {
        const payload = {
          session_id: 'sample-' + session, turn_id: 'turn-' + turn,
          hook_event_name: kind, cwd: 'C:/Sample/측정 프로젝트',
        };
        if (kind === 'PermissionRequest') payload.tool_name = 'Bash';
        const input = JSON.stringify(payload);
        const startedAt = Date.now();
        const child = run(process.execPath, [forwarder, connection], { timeout: 3000, windowsHide: true });
        child.child.stdin.end(input);
        const { stdout, stderr } = await child;
        assert.equal(stdout + stderr, '');
        sent.push({ session: payload.session_id, turn: payload.turn_id, kind, startedAt });
      }
    }
  }
  return sent;
}

function sample() {
  const { user, system } = process.cpuUsage();
  return { wall: performance.now(), cpuMs: (user + system) / 1000, rss: process.memoryUsage.rss() };
}

const round = value => Number(value.toFixed(2));
function interval(start, end) {
  const wall = end.wall - start.wall;
  const cpu = end.cpuMs - start.cpuMs;
  return {
    wallMs: round(wall), cpuMs: round(cpu), cpuPercentOfOneCore: round(cpu / wall * 100),
    rssStartMiB: round(start.rss / 2 ** 20), rssEndMiB: round(end.rss / 2 ** 20),
  };
}

function latencies(values) {
  const sorted = values.sort((a, b) => a - b);
  assert.ok(sorted.every(value => Number.isFinite(value) && value >= 0), '로컬 시계와 수신 시각을 확인하세요.');
  const percentile = p => sorted[Math.ceil(sorted.length * p) - 1];
  return { p50: percentile(0.5), p95: percentile(0.95), max: sorted.at(-1) };
}

async function measure() {
  const directory = await mkdtemp(join(tmpdir(), 'Amatta 측정 '));
  const connection = join(directory, 'connection.json');
  const received = [];
  let collector;
  try {
    collector = await startCollector(connection, { evidence: 'synthetic', writeRecord(record) {
      received.push({
        session: record.nativeSessionId, turn: record.nativeTurnId, kind: record.sourceEvent,
        receivedAt: Date.parse(record.receivedAt), forwardedAt: Date.parse(record.forwardedAt),
      });
    } });
    const idleStart = sample();
    await delay(3000);
    const workStart = sample();
    const driver = await run(process.execPath, [fileURLToPath(import.meta.url), '--send', connection],
      { timeout: 120_000, windowsHide: true });
    const workEnd = sample();

    const sent = JSON.parse(driver.stdout);
    assert.equal(sent.length, 36);
    assert.equal(received.length, sent.length, '모든 측정용 Hook이 수신되어야 합니다.');
    const spawnToReceipt = sent.map(({ session, turn, kind, startedAt }, i) => {
      const row = received[i];
      assert.deepEqual([row.session, row.turn, row.kind], [session, turn, kind]);
      return row.receivedAt - startedAt;
    });
    console.log(JSON.stringify({
      node: process.version, platform: process.platform, arch: process.arch, osRelease: release(),
      logicalProcessors: availableParallelism(), events: received.length,
      collectorIdle: interval(idleStart, workStart), collectorWork: interval(workStart, workEnd),
      spawnToReceiptMs: latencies(spawnToReceipt),
      forwardToReceiptMs: latencies(received.map(row => row.receivedAt - row.forwardedAt)),
    }, null, 2));
  } finally {
    await collector?.close();
    await rmdir(directory);
  }
}

async function desktopSample(application) {
  const { wall, metrics } = await application.evaluate(({ app }) => ({
    wall: performance.now(), metrics: app.getAppMetrics(),
  }));
  const ids = metrics.map(row => [row.pid, row.creationTime]).sort((a, b) => a[0] - b[0]);
  assert.ok(metrics.every(row => Number.isFinite(row.cpu.cumulativeCPUUsage) && row.memory.workingSetSize > 0));
  return {
    ids, types: metrics.map(row => row.type).sort(), wall,
    cpuMs: metrics.reduce((sum, row) => sum + row.cpu.cumulativeCPUUsage * 1000, 0),
    rss: metrics.reduce((sum, row) => sum + row.memory.workingSetSize * 1024, 0),
  };
}

async function measureDesktop() {
  if (process.platform !== 'win32') throw new Error('데스크톱 측정에는 Windows가 필요합니다.');
  const { _electron } = await import('playwright-core');
  const executablePath = (await import('electron')).default;
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const temp = resolve(tmpdir());
  const directory = await mkdtemp(join(temp, 'Amatta desktop 측정 '));
  const connection = join(directory, 'connection.json');
  const profile = join(directory, 'profile');
  let application;
  try {
    await mkdir(profile);
    // Synthetic events exercise the live desktop without raising real OS banners.
    await writeFile(join(profile, 'settings.json'), JSON.stringify({ paused: true }));
    const env = { ...process.env, AMATTA_CONNECTION_FILE: connection };
    delete env.ELECTRON_RUN_AS_NODE;
    application = await _electron.launch({ executablePath, cwd: root,
      args: ['--user-data-dir=' + profile, '.'], env, chromiumSandbox: true, timeout: 30000 });
    const deadline = Date.now() + 15_000;
    let dashboard;
    while (!dashboard && Date.now() < deadline) {
      dashboard = application.windows().find(page => page.url().endsWith('/index.html'));
      if (!dashboard) await delay(50);
    }
    assert.ok(dashboard, '대시보드 창을 찾을 수 없습니다.');
    await dashboard.getByRole('heading', { name: '연결된 세션이 없습니다' }).waitFor();
    await delay(2000);
    const setup = await application.evaluate(({ app, BrowserWindow }) => ({
      profile: app.getPath('userData'), version: process.versions.electron,
      windows: BrowserWindow.getAllWindows().filter(window => window.isVisible()).length,
    }));
    assert.equal(resolve(setup.profile), profile);
    assert.equal(setup.windows, 2, '기본 대시보드와 위젯이 모두 표시되어야 합니다.');
    const idleStart = await desktopSample(application);
    await delay(3000);
    const workStart = await desktopSample(application);
    const sent = await sendHooks(connection);
    await dashboard.locator('button[data-session-id="sample-3"]').waitFor();
    const state = await dashboard.evaluate(() => window.amatta.readState());
    assert.equal(state.sessions.length, 3);
    for (const session of state.sessions) {
      const expected = sent.filter(row => row.session === session.nativeSessionId);
      assert.equal(expected.length, 12);
      const detail = await dashboard.evaluate(({ identity, runId }) => window.amatta.readSessionDetail(identity, runId),
        { identity: { toolId: session.toolId, sessionNamespace: session.sessionNamespace, nativeSessionId: session.nativeSessionId },
          runId: state.runId });
      assert.ok(!Object.hasOwn(session, 'recentActivity') && detail);
      assert.deepEqual(detail.recentActivity.map(row => [row.nativeTurnId, row.sourceEvent]),
        expected.reverse().map(row => [row.turn, row.kind]));
    }
    const workEnd = await desktopSample(application);
    assert.deepEqual(workStart.ids, idleStart.ids, '측정 중 Electron 프로세스 구성이 달라졌습니다.');
    assert.deepEqual(workEnd.ids, workStart.ids, '측정 중 Electron 프로세스 구성이 달라졌습니다.');
    console.log(JSON.stringify({
      electron: setup.version, node: process.version, osRelease: release(), events: sent.length,
      processTypes: workEnd.types, desktopIdle: interval(idleStart, workStart), desktopWork: interval(workStart, workEnd),
    }, null, 2));
  } finally {
    try { await application?.close(); } finally {
      assert.equal(dirname(directory), temp);
      await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  }
}

if (process.argv[2] === '--send' && process.argv.length === 4) process.stdout.write(JSON.stringify(await sendHooks(process.argv[3])));
else if (process.argv[2] === '--desktop' && process.argv.length === 3) await measureDesktop();
else if (process.argv.length === 2) await measure();
else throw new Error('사용법: node scripts/codex/measure.mjs [--desktop]');
