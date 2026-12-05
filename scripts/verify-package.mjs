import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, normalize, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { extractFile, listPackage } from '@electron/asar';

if (process.platform !== 'win32' || process.argv.length !== 3) {
  throw new Error('Windows 사용법: node scripts/verify-package.mjs <win-unpacked 또는 설치 폴더>');
}
const distribution = resolve(process.argv[2]);
const archive = join(distribution, 'resources', 'app.asar');
const manager = join(distribution, 'resources/cli/scripts/codex/manage-hooks.mjs');
const claudeManager = join(distribution, 'resources/cli/scripts/claude-code/manage-hooks.mjs');
const readPacked = name => {
  const data = extractFile(archive, normalize(name));
  assert.ok(data.length, '빈 패키지 파일 ' + name);
  return data;
};
assert.ok((await stat(join(distribution, 'Amatta.exe'))).size > 0);
const pkg = JSON.parse(readPacked('package.json'));
assert.equal(pkg.name, 'amatta');
assert.equal(pkg.main, 'src/main/desktop.mjs');
for (const name of [pkg.main, 'src/preload/desktop.cjs', 'src/preload/widget.cjs', 'src/main/amatta.ico',
  'src/main/terminal-focus.mjs', 'dist/licenses/renderer-dependencies.md']) readPacked(name);
assert.ok((await stat(join(archive + '.unpacked', 'src/main/focus-terminal.ps1'))).size > 0);
const html = readPacked('dist/index.html').toString('utf8');
const assets = Array.from(html.matchAll(/(?:src|href)="\.\/(assets\/[\w.-]+)"/gu), match => match[1]);
assert.ok(assets.some(asset => asset.endsWith('.js')) && assets.some(asset => asset.endsWith('.css')));
for (const asset of assets) readPacked('dist/' + asset);
const files = listPackage(archive).map(name => name.replaceAll('\\', '/').slice(1));
for (const suffix of ['.woff2', '.png']) {
  const asset = files.find(name => name.startsWith('dist/assets/') && name.endsWith(suffix));
  assert.ok(asset, '누락된 위젯 또는 글꼴 리소스 ' + suffix);
  readPacked(asset);
}

// Run the modules from the archive with Node; all Hook inputs and files are disposable.
const scratch = await mkdtemp(join(tmpdir(), 'Amatta 패키지 검증 '));
const connection = join(scratch, 'connection.json');
const hooksFile = join(scratch, '.codex', 'hooks.json');
const run = promisify(execFile);
const options = { cwd: scratch, windowsHide: true, timeout: 8000 };
let collector;
try {
  for (const name of ['src/main/collector.mjs', 'src/main/desktop-state.mjs', ...files.filter(file => file === 'src/main/session-status.mjs'),
    'src/adapters/codex/hook.mjs', 'src/adapters/codex/app-server.mjs', 'src/adapters/claude-code/hook.mjs',
    ...files.filter(file => file.startsWith('node_modules/ws/') && /\.(?:js|mjs|json)$/u.test(file)),
    'src/domain/notification-policy.mjs', 'src/domain/session-store.mjs', 'src/domain/observation.mjs']) {
    await mkdir(dirname(join(scratch, name)), { recursive: true });
    await writeFile(join(scratch, name), readPacked(name), { flag: 'wx' });
  }
  const { startCollector } = await import(pathToFileURL(join(scratch, 'src/main/collector.mjs')));
  const { readDesktopState, readSessionDetail } = await import(pathToFileURL(join(scratch, 'src/main/desktop-state.mjs')));
  collector = await startCollector(connection, { evidence: 'synthetic' });
  await mkdir(dirname(hooksFile));
  const original = Buffer.from('\uFEFF{\r\n  "hooks": { "Stop": [] }\r\n}\r\n');
  await writeFile(hooksFile, original);
  await run(process.execPath, [manager, 'install', hooksFile, connection], options);
  const settings = JSON.parse((await readFile(hooksFile, 'utf8')).replace(/^\uFEFF/u, ''));
  const [{ hooks: [{ command }] }] = settings.hooks.Stop;
  const hook = run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], options);
  hook.child.stdin.end(JSON.stringify({ session_id: 'package-test', turn_id: 'turn-package', cwd: scratch, hook_event_name: 'Stop' }));
  const { stdout, stderr } = await hook;
  assert.equal(stdout + stderr, '');
  const state = await readDesktopState(connection);
  assert.equal(state.evidence, 'synthetic');
  assert.equal(state.sessions.length, 1);
  const [session] = state.sessions;
  assert.equal(session.nativeSessionId, 'package-test');
  assert.ok(!Object.hasOwn(session, 'recentActivity'));
  const identity = { toolId: session.toolId, sessionNamespace: session.sessionNamespace, nativeSessionId: session.nativeSessionId };
  const detail = await readSessionDetail(connection, identity, state.runId);
  assert.equal(detail.recentActivity[0].kind, 'stop-signal');
  assert.equal(session.waiting, 'unknown');
  assert.equal(session.execution, 'unknown');
  const claudeFile = join(scratch, '.claude', 'settings.local.json');
  await run(process.execPath, [claudeManager, 'install', claudeFile, connection], options);
  const claudeSettings = JSON.parse(await readFile(claudeFile, 'utf8'));
  const [{ hooks: [handler] }] = claudeSettings.hooks.PermissionRequest;
  assert.equal(normalize(handler.command), normalize(process.execPath));
  const claude = run(handler.command, handler.args, options);
  claude.child.stdin.end(JSON.stringify({ session_id: 'package-test', cwd: scratch, hook_event_name: 'PermissionRequest' }));
  const claudeOutput = await claude;
  assert.equal(claudeOutput.stdout + claudeOutput.stderr, '');
  const mixed = await readDesktopState(connection);
  assert.equal(mixed.sessions.length, 2);
  assert.equal(mixed.sessions.find(s => s.toolId === 'claude-code').attention, 'approval');
  assert.equal(mixed.sessions.find(s => s.toolId === 'codex').attention, 'review');
  await run(process.execPath, [claudeManager, 'uninstall', claudeFile], options);
  await assert.rejects(stat(claudeFile), { code: 'ENOENT' });
  assert.deepEqual(JSON.parse((await readFile(hooksFile, 'utf8')).replace(/^\uFEFF/u, '')), settings);
  await run(process.execPath, [manager, 'uninstall', hooksFile], options);
  assert.deepEqual(await readFile(hooksFile), original);
  console.log('Amatta ' + pkg.version + ' Windows 패키지 리소스, Codex·Claude Code Hook 설치·합성 신호 분리·원복 통과');
} finally {
  try { await collector?.close(); }
  finally { await rm(scratch, { recursive: true, force: true, maxRetries: 3 }); }
}
