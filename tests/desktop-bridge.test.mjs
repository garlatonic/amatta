import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import { codexHookCapabilities } from '../src/adapters/codex/hook.mjs';
import { createSessionStore } from '../src/domain/session-store.mjs';
import { createSettingsStore } from '../src/main/desktop-settings.mjs';
import { startCollector } from '../src/main/collector.mjs';
import { readDesktopState, readProjectPath, readSessionDetail } from '../src/main/desktop-state.mjs';

async function workspace(t) {
  const directory = await mkdtemp(join(tmpdir(), 'amatta-desktop-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

test('데스크톱이 구형 수집기를 읽고 새 연결 파일과 세션 키로 경로를 다시 조회한다', async t => {
  const connectionFile = join(await workspace(t), 'connection.json');
  assert.equal((await readDesktopState(connectionFile)).connection, 'unavailable');
  let token = 'a'.repeat(64);
  const store = createSessionStore();
  store.apply({
    toolId: 'codex', channel: 'hook', nativeSessionId: 'session', nativeTurnId: 'turn',
    kind: 'stop-signal', sourceEvent: 'Stop', receivedAt: new Date().toISOString(),
  });
  const [session] = store.snapshot();
  session.statusText = '응답 종료 신호 · 현재 진행 여부 미확인';
  const state = { sessions: [session], capabilities: [codexHookCapabilities], evidence: 'synthetic' };
  let legacy = true;
  let reply = state;
  const routes = [];
  const server = createServer((req, res) => {
    routes.push(req.url);
    if (req.headers.authorization !== 'Bearer ' + token) return res.writeHead(401).end();
    if (req.url === '/desktop-summary' || req.url.startsWith('/desktop-session?')) return res.writeHead(404).end();
    if (legacy && req.url === '/desktop-state') return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(reply));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const port = server.address().port;
  await writeFile(connectionFile, JSON.stringify({ port, token: 'b'.repeat(64) }));
  assert.equal((await readDesktopState(connectionFile)).connection, 'unavailable');
  await writeFile(connectionFile, JSON.stringify({ port, token }));
  const first = await readDesktopState(connectionFile);
  assert.equal(first.connection, 'connected');
  assert.match(first.runId, /^legacy-/u);
  assert.deepEqual(routes.slice(-2), ['/desktop-state', '/state']);
  assert.equal(first.sessions[0].statusText, '응답 종료 신호');
  assert.equal(first.sessions[0].projectPath, undefined);
  legacy = false;
  session.projectPath = 'C:\\테스트 경로\\project';
  session.recentActivity = [{ ...session.lastObservation, disposition: 'applied', privateValue: 'hidden' }];
  reply = { ...state, token };
  const next = await readDesktopState(connectionFile);
  assert.equal(next.sessions[0].projectPath, 'C:/테스트 경로/project');
  assert.equal(next.sessions[0].recentActivity, undefined);
  assert.equal(next.sessions[0].latestActivity.kind, 'stop-signal');
  assert.equal(next.sessions[0].latestActivity.privateValue, undefined);
  const identity = { toolId: 'codex', sessionNamespace: 'hook', nativeSessionId: 'session' };
  const detail = await readSessionDetail(connectionFile, identity, next.runId);
  assert.equal(detail.statusText, '응답 종료 신호');
  assert.equal(detail.recentActivity[0].kind, 'stop-signal');
  assert.equal(detail.recentActivity[0].privateValue, undefined);
  token = 'c'.repeat(64);
  await writeFile(connectionFile, JSON.stringify({ port, token }));
  const rotated = await readDesktopState(connectionFile);
  assert.notEqual(rotated.runId, next.runId);
  assert.equal(await readSessionDetail(connectionFile, identity, next.runId), null);
  assert.equal((await readSessionDetail(connectionFile, identity, rotated.runId)).nativeSessionId, identity.nativeSessionId);
  reply = { ...state, runId: 'replacement' };
  assert.equal(await readSessionDetail(connectionFile, identity, next.runId), null);
  assert.equal(next.token, undefined);
  assert.equal(await readProjectPath(connectionFile, ['codex', 'hook', 'session']), 'C:/테스트 경로/project');
  assert.equal(await readProjectPath(connectionFile, ['codex', 'other', 'session']), null);
  assert.equal(await readProjectPath(connectionFile, session.projectPath), null);
  session.projectPath = '\\\\server\\공유 폴더\\project';
  assert.equal((await readDesktopState(connectionFile)).sessions[0].projectPath, '//server/공유 폴더/project');
  assert.equal(await readProjectPath(connectionFile, ['codex', 'hook', 'session']), '//server/공유 폴더/project');
  reply = { ...state, sessions: [{ ...session, requests: 'invalid' }] };
  assert.equal((await readDesktopState(connectionFile)).connection, 'unavailable');
});

test('인증된 요약과 선택 상세만 조회하고 같은 실행·세션에서 렌더한 알림만 읽을 수 있다', async t => {
  const connectionFile = join(await workspace(t), 'connection.json');
  // Non-BMP code points and URL query delimiters must survive IPC → HTTP → store.
  const first = { toolId: 'codex', sessionNamespace: 'hook', nativeSessionId: '𠮷'.repeat(250) + ' A & B' };
  const second = { ...first, nativeSessionId: 'second' };
  const store = createSessionStore();
  for (const identity of [first, second]) {
    store.apply({ ...identity, nativeTurnId: 'turn', channel: 'hook', kind: 'prompt-submit',
      sourceEvent: 'UserPromptSubmit', receivedAt: new Date().toISOString() });
  }
  let listings = 0;
  const details = [];
  const collector = await startCollector(connectionFile, { evidence: 'synthetic', store: {
    listSessions() { listings++; return store.listSessions(); },
    sessionDetail(identity) { details.push(identity); return store.sessionDetail(identity); },
    snapshot() { throw new Error('전체 이력을 조회했습니다.'); },
  } });
  t.after(() => collector.close());
  const { port, token } = JSON.parse(await readFile(connectionFile));
  const base = 'http://127.0.0.1:' + port;
  const path = '/desktop-session?' + new URLSearchParams(first);
  const headers = { authorization: 'Bearer ' + token };
  for (const route of ['/desktop-summary', path]) {
    assert.equal((await fetch(base + route)).status, 401);
  }
  for (const route of ['/desktop-session', path + '&toolId=codex', path + '&extra=bad']) {
    assert.equal((await fetch(base + route, { headers })).status, 400);
  }
  const list = await readDesktopState(connectionFile);
  assert.equal(list.connection, 'connected');
  assert.equal(list.sessionTrackingLimited, false);
  assert.equal(list.sessions.length, 2);
  for (const key of ['turns', 'requests', 'recentActivity', 'unassigned', 'widgetReminderIds']) {
    assert.ok(list.sessions.every(session => !Object.hasOwn(session, key)));
  }
  assert.deepEqual([listings, details.length], [1, 0]);
  const receipt = { identity: first, sequence: list.sessions[0].lastObservation.sequence, runId: list.runId, id: 10 };
  const captured = [receipt, { ...receipt, id: 11, identity: second }, { ...receipt, id: 12, sequence: 100 },
    { ...receipt, id: 13, runId: 'old' }];
  const one = await readSessionDetail(connectionFile, first, list.runId, captured);
  assert.equal(one.nativeSessionId, first.nativeSessionId);
  assert.equal(one.turns.length, 1);
  assert.deepEqual(one.widgetReminderIds, [receipt.id]);
  assert.equal(listings, 1);
  assert.deepEqual(details, [first]);
  assert.equal(await readSessionDetail(connectionFile, first, 'other'), null);
  assert.equal(await readSessionDetail(connectionFile, { ...first, nativeSessionId: 'expired' }, list.runId), null);
  await assert.rejects(readSessionDetail(connectionFile, { ...first, untrusted: true }, list.runId));
  for (const nativeSessionId of ['𠮷'.repeat(257), '\ud800']) {
    await assert.rejects(readSessionDetail(connectionFile, { ...first, nativeSessionId }, list.runId));
  }
});

test('요약과 상세 조회에서 큰 응답·응답 지연·다른 세션의 상세는 노출하지 않는다', async t => {
  const file = join(await workspace(t), 'connection.json');
  const target = { toolId: 'codex', sessionNamespace: 'hook', nativeSessionId: 'selected' };
  const store = createSessionStore();
  store.apply({ ...target, nativeSessionId: 'other', channel: 'hook', nativeTurnId: 'turn',
    kind: 'prompt-submit', sourceEvent: 'UserPromptSubmit', receivedAt: new Date().toISOString() });
  const session = { ...store.snapshot()[0], statusText: '작업 중' };
  const routes = [];
  let mode = 'large';
  const server = createServer((req, res) => {
    routes.push(req.url.split('?')[0]);
    res.setHeader('Content-Type', 'application/json');
    if (mode === 'wrong-session') return res.end(JSON.stringify({ runId: 'run', session }));
    if (mode === 'large') res.setHeader('Content-Length', 16 * 1024 * 1024 + 1);
    res.flushHeaders();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  await writeFile(file, JSON.stringify({ port: server.address().port, token: 'a'.repeat(64) }));
  for (mode of ['large', 'slow']) {
    const [state] = await Promise.all([readDesktopState(file), assert.rejects(readSessionDetail(file, target, 'run'))]);
    assert.equal(state.connection, 'unavailable');
    if (mode === 'large') assert.match(state.message, /수집기가 보낸 데이터를 읽을 수 없어요/u);
  }
  mode = 'wrong-session';
  await assert.rejects(readSessionDetail(file, target, 'run'), /세션 기록을 불러오지 못했어요/u);
  assert.ok(routes.every(path => ['/desktop-summary', '/desktop-session'].includes(path)));
});

test('알림 설정은 변경 순서대로 저장되고 앱을 다시 열어도 유지된다', async t => {
  const path = join(await workspace(t), 'settings.json');
  const settings = createSettingsStore(path);
  const initial = await settings.read();
  assert.deepEqual(initial, { paused: false, stop: true, approval: true, input: true });
  const first = settings.write({ ...initial, stop: false });
  const last = { ...initial, approval: false, paused: true };
  await Promise.all([first, settings.write(last)]);
  assert.deepEqual(await createSettingsStore(path).read(), last);
  await assert.rejects(settings.write({ ...last, extra: 'unknown' }));
  await assert.rejects(settings.write({ ...last, input: 'true' }));
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), { ...last, widgetVisible: true });
});

test('테마 기본값과 선택을 복원하고 다른 설정의 동시 변경을 보존한다', async t => {
  const file = join(await workspace(t), 'settings.json');
  const store = createSettingsStore(file);
  assert.equal(await store.readTheme(), 'system');
  await writeFile(file, JSON.stringify({ paused: true, locale: 'ko-KR' }));
  assert.equal(await store.readTheme(), 'system');
  await Promise.all([store.writeTheme('light'), store.writeWidgetVisible(false), store.writeTheme('dark')]);
  const restarted = createSettingsStore(file);
  assert.equal(await restarted.readTheme(), 'dark');
  assert.equal(await restarted.readWidgetVisible(), false);
  assert.equal((await restarted.read()).paused, true);
  assert.equal(JSON.parse(await readFile(file, 'utf8')).locale, 'ko-KR');
  for (const invalid of [null, 'auto', '', {}]) await assert.rejects(store.writeTheme(invalid));
  assert.equal(await store.readTheme(), 'dark');
  assert.equal(await store.writeTheme('system'), 'system');
  assert.equal(await restarted.readTheme(), 'system');
  await writeFile(file, JSON.stringify({ paused: true, theme: 'broken' }));
  assert.equal(await restarted.readTheme(), 'system');
  assert.equal((await restarted.read()).paused, true);
});

test('기존 설정을 읽고 트레이·위젯·설정 화면의 동시 변경을 함께 보존한다', async t => {
  const file = join(await workspace(t), 'settings.json');
  await writeFile(file, JSON.stringify({ paused: true, stop: false, approval: true, input: false, details: true, locale: 'ko-KR' }));
  const store = createSettingsStore(file);
  assert.equal(await store.readWidgetVisible(), true);
  assert.deepEqual(await store.read(), { paused: true, stop: false, approval: true, input: false });
  await Promise.all([store.update({ paused: false }), store.writeWidgetVisible(false), store.write({ input: true })]);
  const restarted = createSettingsStore(file);
  assert.deepEqual(await restarted.read(), { paused: false, stop: false, approval: true, input: true });
  assert.equal(JSON.parse(await readFile(file, 'utf8')).locale, 'ko-KR');
  assert.equal(await restarted.readWidgetVisible(), false);
  await assert.rejects(store.writeWidgetVisible('false'));
  await assert.rejects(store.write({ widgetVisible: true }));
});

test('유효하지 않은 기존 알림 설정은 기본값으로 열거나 덮어쓰지 않고 복원 후 다시 읽는다', async t => {
  const file = join(await workspace(t), 'settings.json');
  const store = createSettingsStore(file);
  for (const contents of ['{"paused":true,', 'null', '[]', '{"paused":"true"}', '{"stop":0}', '{"widgetVisible":null}']) {
    await writeFile(file, contents);
    await assert.rejects(store.read(), /설정을 읽을 수 없습니다/);
    await assert.rejects(store.readWidgetVisible());
    await assert.rejects(store.write({ stop: false }));
    await assert.rejects(store.writeWidgetVisible(false));
    assert.equal(await readFile(file, 'utf8'), contents);
  }
  await writeFile(file, '{"paused":true}');
  assert.deepEqual(await store.read(), { paused: true, stop: true, approval: true, input: true });
});

test('저장 후 크기 제한을 넘는 설정 변경은 기존 설정을 보존한다', async t => {
  const file = join(await workspace(t), 'settings.json');
  const contents = JSON.stringify({ paused: true, note: 'a'.repeat(4040) });
  await writeFile(file, contents);
  const store = createSettingsStore(file);
  assert.equal((await store.read()).paused, true);
  await assert.rejects(store.write({ stop: false }), /크기 제한/);
  assert.equal(await readFile(file, 'utf8'), contents);
});

function characterPng(width = 128, height = 128, animated = false) {
  const chunk = (type, body) => {
    const result = Buffer.alloc(body.length + 12);
    result.writeUInt32BE(body.length);
    result.write(type, 4, 4, 'ascii');
    body.copy(result, 8);
    result.writeUInt32BE(crc32(result.subarray(4, -4)), result.length - 4);
    return result;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6; // RGBA
  const rowBytes = 4 * width + 1;
  const pixels = randomBytes(rowBytes * height);
  for (let y = 0; y < height; y++) pixels[y * rowBytes] = 0; // Unfiltered scanline.
  const parts = [Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header)];
  if (animated) parts.push(chunk('acTL', Buffer.from('0000000100000000', 'hex')));
  parts.push(chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0)));
  return 'data:image/png;base64,' + Buffer.concat(parts).toString('base64');
}

test('위젯 모양과 캐릭터 이미지를 함께 저장하고 심플형으로 바꿔도 이미지를 보존한다', async t => {
  const file = join(await workspace(t), 'settings.json');
  const store = createSettingsStore(file);
  assert.deepEqual(await store.readWidgetAppearance(), { mode: 'simple', image: null });
  const image = characterPng();
  assert.ok(image.length > 4096);
  await Promise.all([
    store.writeWidgetAppearance({ mode: 'character' }), store.write({ approval: false }),
    store.writeWidgetAppearance({ image }), store.writeWidgetVisible(false),
  ]);
  const restarted = createSettingsStore(file);
  assert.deepEqual(await restarted.readWidgetAppearance(), { mode: 'character', image });
  assert.equal((await restarted.read()).approval, false);
  assert.equal(await restarted.readWidgetVisible(), false);
  assert.deepEqual(await restarted.writeWidgetAppearance({ mode: 'simple' }), { mode: 'simple', image });
  assert.deepEqual(await restarted.writeWidgetAppearance({ mode: 'character', image: null }), { mode: 'character', image: null });
  assert.deepEqual(await createSettingsStore(file).readWidgetAppearance(), { mode: 'character', image: null });
});

test('지원하지 않는 위젯 모드와 잘못된 이미지가 이전 설정을 덮어쓰지 않는다', async t => {
  const store = createSettingsStore(join(await workspace(t), 'settings.json'));
  const initial = await store.writeWidgetAppearance({ mode: 'character', image: characterPng(1, 1) });
  for (const invalid of [
    {}, { mode: 'pet' }, { visible: true }, { image: 'https://example.com/pet.png' },
    { image: 'data:image/png;base64,SGVsbG8=' }, { image: characterPng(129, 1) },
    { image: characterPng(1, 1, true) }, { image: initial.image.slice(0, -8) },
    { image: 'data:image/png;base64,' + 'A'.repeat(150_000) },
  ]) await assert.rejects(store.writeWidgetAppearance(invalid));
  assert.deepEqual(await store.readWidgetAppearance(), initial);
});
