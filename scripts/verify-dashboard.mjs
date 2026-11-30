import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { _electron } from 'playwright-core';
import { launchRenderer } from './verify-renderer-host.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const runFile = promisify(execFile);
const screenshotDir = process.env.AMATTA_SCREENSHOT_DIR;
const args = process.argv.slice(2);
const rendererOnly = args.length === 1 && args[0] === '--renderer-only';
const packagedExe = args.length === 2 && args[0] === '--packaged' && args[1].trim() ? resolve(args[1]) : null;
if (args.length && !rendererOnly && !packagedExe) {
  throw new Error('사용법: node scripts/verify-dashboard.mjs [--renderer-only | --packaged "Amatta.exe 경로"]');
}
if (packagedExe && (process.platform !== 'win32' || !packagedExe.toLowerCase().endsWith('.exe') ||
    !(await stat(packagedExe).catch(() => null))?.isFile())) {
  throw new Error('Windows에 설치하거나 압축을 푼 Amatta 실행 파일을 지정하세요: ' + packagedExe);
}
const label = rendererOnly ? '브라우저 렌더러' : packagedExe ? '패키징한 Amatta' : 'Electron 대시보드';
const scriptsRoot = join(packagedExe ? join(dirname(packagedExe), 'resources', 'cli') : root, 'scripts');

async function screenshot(page, name, options = {}) {
  if (!screenshotDir) return;
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await mkdir(screenshotDir, { recursive: true });
  await page.screenshot({ path: join(screenshotDir, name + '.png'), animations: 'disabled',
    omitBackground: name === 'widget-character', ...options });
}

async function captureCharacterBackdrops(widget) {
  if (!screenshotDir) return;
  const html = widget.locator('html');
  const previous = await html.evaluate(element => element.style.backgroundColor);
  try {
    for (const [name, color] of [['light', '#fafafa'], ['dark', '#202124']]) {
      await html.evaluate((element, backdrop) => { element.style.backgroundColor = backdrop; }, color);
      await screenshot(widget, 'widget-character-' + name, { scale: 'css' });
    }
  } finally {
    await html.evaluate((element, backdrop) => { element.style.backgroundColor = backdrop; }, previous);
  }
}

function summaryIndicator(page, name) {
  return page.getByRole('region', { name: '관측 요약' }).getByRole('img', { name, exact: true });
}

async function verifySummaryTooltips(page) {
  await page.locator('#session-detail').focus();
  await page.getByRole('tooltip').waitFor({ state: 'hidden' });
  const indicators = [
    { name: '관측 중인 세션 2개', text: '2' },
    { name: '확인 필요 1개', text: '1' },
    { name: '알림 일시 정지 꺼짐', text: '' },
  ].map(({ name, text }) => ({
    name, text, trigger: summaryIndicator(page, name),
    tooltip: page.getByRole('tooltip', { name: new RegExp('^' + name + '\\s*\\S') }),
  }));
  for (const { name, text, trigger, tooltip } of indicators) {
    assert.equal((await trigger.innerText()).trim(), text);
    await trigger.hover();
    await tooltip.waitFor();
    if (name === '확인 필요 1개') await screenshot(page, 'summary-tooltip');
    await page.keyboard.press('Escape');
    await tooltip.waitFor({ state: 'hidden' });
  }
  await indicators[0].trigger.focus();
  for (const [index, { trigger, tooltip }] of indicators.entries()) {
    if (index > 0) await page.keyboard.press('Tab');
    assert.ok(await trigger.evaluate(element => element === document.activeElement), '지표 탭 이동 순서');
    await tooltip.waitFor();
    await page.keyboard.press('Escape');
    await tooltip.waitFor({ state: 'hidden' });
  }
}

async function firstFont(locator) {
  const family = await locator.evaluate(element => getComputedStyle(element).fontFamily.split(',')[0].trim().replace(/^["']|["']$/gu, ''));
  assert.match(family, /^Pretendard(?:\s*Variable)?$/iu, '첫 번째 글꼴은 Pretendard여야 합니다.');
  return family;
}

async function assertAligned(page, selectors) {
  const positions = await Promise.all(selectors.map(selector => page.locator(selector).first()
    .evaluate(element => element.getBoundingClientRect().left)));
  assert.ok(Math.max(...positions) - Math.min(...positions) <= 1,
    '왼쪽 기준선이 다릅니다. ' + selectors.map((selector, index) => selector + ' ' + positions[index]).join(', '));
}

async function verifyDocumentFont(page) {
  const family = await firstFont(page.locator('body'));
  const samples = await page.evaluate(async name => {
    await document.fonts.ready;
    return Promise.all(['전체', 'Amatta'].map(async text => {
      const faces = await document.fonts.load('16px "' + name + '"', text);
      return { text, loaded: faces.length > 0 && faces.every(face => face.status === 'loaded') };
    }));
  }, family);
  for (const sample of samples) assert.ok(sample.loaded, family + ' 글꼴 로드 실패 · ' + sample.text);
}

async function verifyKoreanGlyphs(page) {
  const session = await page.context().newCDPSession(page);
  try {
    await session.send('DOM.enable');
    await session.send('CSS.enable');
    const { root: document } = await session.send('DOM.getDocument');
    // The filter has only the two Korean characters "전체", with no icon or Latin text.
    const { nodeId } = await session.send('DOM.querySelector', { nodeId: document.nodeId, selector: 'button[data-filter="all"]' });
    assert.ok(nodeId, '전체 필터 노드를 찾을 수 없습니다.');
    const { fonts } = await session.send('CSS.getPlatformFontsForNode', { nodeId });
    const rendered = fonts.filter(font => font.glyphCount > 0);
    assert.ok(rendered.length > 0 && rendered.every(font => font.isCustomFont && /pretendard/iu.test(font.familyName + ' ' + font.postScriptName)),
      '전체 필터의 실제 한글 글리프에 내장 Pretendard를 사용해야 합니다. ' + JSON.stringify(rendered));
  } finally {
    await session.detach();
  }
}

async function sendHook(connectionFile, session, kind, fields = {}, toolId = 'codex') {
  const forwarder = join(scriptsRoot, toolId, 'forward-hook.mjs');
  const child = runFile(process.execPath, [forwarder, connectionFile],
    { timeout: 4000, windowsHide: true });
  child.child.stdin.end(JSON.stringify({ session_id: session.id, cwd: session.path, hook_event_name: kind, ...fields }));
  const { stdout, stderr } = await child;
  assert.equal(stdout + stderr, '');
}

async function verifyToolFilter(page, connection, working) {
  await sendHook(connection, working, 'Elicitation', { prompt_id: 'claude-prompt' }, 'claude-code');
  const filter = page.getByLabel('도구 필터', { exact: true });
  const detail = page.locator('#session-detail');
  await filter.getByRole('radio', { name: 'Claude Code', exact: true }).click();
  await detail.getByText('입력 요청 발생 · 현재 대기 여부와 해소 여부 미확인', { exact: true }).waitFor();
  assert.deepEqual(await page.locator('button[data-session-id]').evaluateAll(rows => rows.map(row => row.dataset.toolId)), ['claude-code']);
  await filter.getByRole('radio', { name: 'Codex CLI', exact: true }).click();
  await page.locator('button[data-tool-id="codex"][data-session-id="' + working.id + '"]').click();
  await detail.getByText('응답 종료 신호 · 현재 진행 여부 미확인', { exact: true }).waitFor();
}

async function verifyRetainedDetail(page, connectionFile, working) {
  const sample = { id: 'retention-sample', path: 'C:/Work/Retention' };
  const turn = 'retention-turn';
  await sendHook(connectionFile, sample, 'UserPromptSubmit', { turn_id: turn });
  const { port, token } = JSON.parse(await readFile(connectionFile, 'utf8'));
  // Anonymous approvals are separate occurrences. The 129th exceeds the per-session limit.
  const payload = {
    session_id: sample.id, cwd: sample.path, turn_id: turn, hook_event_name: 'PermissionRequest', tool_name: 'Bash',
  };
  for (let index = 0; index < 129; index++) {
    const response = await fetch('http://127.0.0.1:' + port + '/events', {
      method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({ toolId: 'codex', channel: 'hook', deliveryId: randomUUID(), forwardedAt: new Date().toISOString(), payload }),
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(response.status, 204);
  }
  const summaries = await waitForBridgeState(() => page.evaluate(() => window.amatta.readState()),
    state => state.sessions.some(session => session.nativeSessionId === sample.id && session.historyTruncated && session.requestTrackingLimited),
    '보관 한도에 도달한 세션이 요약에 표시되어야 합니다.');
  for (const session of summaries.sessions) {
    for (const field of ['recentActivity', 'requests', 'turns', 'unassigned', 'widgetReminderIds']) {
      assert.ok(!Object.hasOwn(session, field), '목록 응답에 상세 필드가 포함되었습니다: ' + field);
    }
  }

  await page.locator('button[data-session-id="' + working.id + '"]').click();
  const detail = page.locator('#session-detail');
  await detail.getByText(working.id, { exact: true }).waitFor();
  assert.equal(await detail.getByText('일부 요청 추적 제한', { exact: true }).count(), 0);
  await page.locator('button[data-session-id="' + sample.id + '"]').click();
  await detail.getByText(sample.id, { exact: true }).waitFor();
  await detail.getByText('최근 기록만 표시', { exact: true }).waitFor();
  await detail.getByText('일부 요청 추적 제한', { exact: true }).waitFor();
  await detail.getByRole('heading', { name: '요청 기록 128' }).waitFor();
  assert.equal(await detail.getByText(working.id, { exact: true }).count(), 0);
}

async function verifyMotionCycle(widget, reaction, duration) {
  const selector = '[data-reaction="' + reaction + '"] .widget-pet-sprite';
  // Wait for a second real iteration. A one-shot animation or one reset by each poll cannot pass.
  await widget.waitForFunction(selector => {
    const animation = document.querySelector(selector)?.getAnimations()[0];
    return animation?.effect.getComputedTiming().currentIteration >= 1;
  }, selector, { timeout: duration + 6500, polling: 80 });
  const cycle = await widget.locator(selector).evaluate(sprite => {
    const effect = sprite.getAnimations()[0].effect;
    const frames = effect.getKeyframes();
    return {
      duration: effect.getTiming().duration, repeats: effect.getTiming().iterations === Infinity,
      moving: frames.map(frame => frame.transform !== 'none'),
      finalRest: (1 - frames.at(-2).computedOffset) * effect.getTiming().duration,
    };
  });
  assert.equal(cycle.duration, duration);
  assert.ok(cycle.repeats);
  if (reaction === 'idle') {
    assert.ok(cycle.moving.includes(true), '기본 모션이 실제 자세를 바꿉니다.');
  } else {
    assert.ok(Math.abs(cycle.finalRest - 2000) < 20, '동작 뒤 약 2초간 기본 자세가 유지됩니다.');
    assert.deepEqual(cycle.moving.slice(-2), [false, false]);
    if (reaction === 'request') assert.deepEqual(cycle.moving.slice(0, 5), [false, true, false, true, false]);
  }
}

async function waitForBridgeState(read, matches, description) {
  const deadline = performance.now() + 10000;
  do {
    const state = await read();
    if (matches(state)) return state;
    await delay(80);
  } while (performance.now() < deadline);
  assert.fail(description);
}

async function verifyUnseenReactions(dashboard, connection, approval, working, ended) {
  const { page, widget } = dashboard;
  const pet = widget.locator('[data-widget-mode="character"]');
  const detail = page.locator('#session-detail');
  const reaction = kind => widget.locator('[data-reaction="' + kind + '"]').waitFor();
  const target = (kind, session) => waitForBridgeState(
    () => widget.evaluate(() => window.amattaWidget.readState()),
    state => state.reaction === kind && state.target?.nativeSessionId === session.id,
    '위젯에 대상 세션의 반응이 도착해야 합니다.',
  );
  const settings = page.getByRole('button', { name: '설정', exact: true });
  await widget.bringToFront();
  await widget.emulateMedia({ reducedMotion: 'no-preference' });
  await verifyMotionCycle(widget, 'idle', 4000);

  await sendHook(connection, approval, 'PermissionRequest', { turn_id: 'turn-a', tool_name: 'Bash' });
  await sendHook(connection, approval, 'Stop', { turn_id: 'turn-a', stop_hook_active: false });
  await sendHook(connection, working, 'Stop', { turn_id: 'turn-b', stop_hook_active: false });
  await page.bringToFront();
  await page.locator('button[data-session-id="' + ended.id + '"]').click();
  await detail.getByText(ended.id, { exact: true }).waitFor();
  await target('request', approval);
  await verifyMotionCycle(widget, 'request', 2680);
  await pet.click();
  await detail.getByText(approval.id, { exact: true }).waitFor();
  await target('stop', working);
  await verifyMotionCycle(widget, 'stop', 2560);
  await pet.click();
  await detail.getByText(working.id, { exact: true }).waitFor();
  await reaction('idle');
  await detail.getByText('응답 종료 신호 · 현재 진행 여부 미확인', { exact: true }).waitFor();

  const selected = await page.evaluate(async id => {
    const state = await window.amatta.readState();
    const { toolId, sessionNamespace, nativeSessionId } = state.sessions.find(item => item.nativeSessionId === id);
    return { identity: { toolId, sessionNamespace, nativeSessionId }, runId: state.runId };
  }, working.id);
  const readSelected = () => page.evaluate(({ identity, runId }) => window.amatta.readSessionDetail(identity, runId), selected);
  assert.equal((await readSelected()).nativeSessionId, working.id);
  await dashboard.closeWindow();
  assert.equal(await readSelected(), null, '트레이에 숨긴 창은 실제 선택 세션의 상세를 조회할 수 없습니다.');
  // Electron can suspend painting while hidden. The browser host stays active
  // and can also assert that React released its detail poll.
  if (rendererOnly) await detail.waitFor({ state: 'detached' });
  await widget.emulateMedia({ reducedMotion: 'reduce' });
  await sendHook(connection, working, 'PermissionRequest', { turn_id: 'turn-b', tool_name: 'Bash' });
  await target('request', working);
  await reaction('request');
  assert.equal(await pet.locator('.widget-pet-sprite').evaluate(sprite => sprite.getAnimations().length), 0);
  await pet.click();
  await detail.getByText('승인 요청 발생 · 현재 대기 여부와 해소 여부 미확인', { exact: true }).waitFor();
  await reaction('idle');
  assert.equal(await pet.locator('.widget-pet-sprite').evaluate(sprite => sprite.getAnimations().length), 0);
  await widget.emulateMedia({ reducedMotion: 'no-preference' });

  await settings.click();
  await sendHook(connection, approval, 'PermissionRequest', { turn_id: 'turn-a', tool_name: 'Bash' });
  await target('request', approval);
  const approvalSetting = page.getByRole('switch', { name: '승인 요청', exact: true });
  await approvalSetting.click();
  await reaction('idle');
  await approvalSetting.click();
}

async function verifyWidgetSize(dashboard, width, height) {
  await dashboard.widget.waitForFunction(({ width, height, native }) => {
    // At 175% Windows rounds each edge to device pixels before Chromium reports CSS pixels.
    const tolerance = native && !Number.isInteger(devicePixelRatio) ? 1 : 0;
    return Math.abs(innerWidth - width) <= tolerance && Math.abs(innerHeight - height) <= tolerance;
  }, { width, height, native: !rendererOnly });
  if (!rendererOnly) assert.deepEqual(await dashboard.widgetLimits(), [[width, height], [width, height]]);
}

async function verifyWidgetAppearance(dashboard, directory, connection, approval, working, ended) {
  const { page, widget } = dashboard;
  const simple = page.getByRole('radio', { name: '심플형', exact: true });
  const character = page.getByRole('radio', { name: '캐릭터형', exact: true });
  const pet = widget.locator('button[data-widget-mode="character"]');
  const petImage = pet.locator('img');
  await page.getByRole('heading', { name: '위젯 모양' }).waitFor();
  assert.equal(await simple.isChecked(), true);
  await character.click();
  await verifyWidgetSize(dashboard, 100, 88);
  await widget.waitForFunction(() => document.querySelector('.widget-pet-image')?.naturalWidth > 0);
  const builtin = await petImage.getAttribute('src');
  assert.equal(await pet.getAttribute('data-reaction'), 'idle', '이전에 수신한 승인 요청을 모션으로 재생하지 않습니다.');
  assert.equal(await pet.getAttribute('title'), '관측 중인 세션 2개, 확인 필요 1개 · 세션 상세 열기');
  assert.equal(await pet.locator('[data-widget-badge="attention"]').innerText(), '1');
  assert.ok(await widget.evaluate(() => [document.documentElement, document.body, document.getElementById('root')].every(
    element => getComputedStyle(element).backgroundColor === 'rgba(0, 0, 0, 0)')), '캐릭터 주변 바탕은 투명해야 합니다.');
  await screenshot(widget, 'widget-character');
  await captureCharacterBackdrops(widget);
  await pet.click();
  await page.locator('#session-detail').getByText(approval.id, { exact: true }).waitFor();
  await page.getByRole('button', { name: '설정', exact: true }).click();
  await waitForBridgeState(() => page.evaluate(() => window.amatta.readState()),
    state => state.notificationFeed === 'connected', '알림 스트림이 연결되어야 합니다.');
  await verifyUnseenReactions(dashboard, connection, approval, working, ended);
  await page.getByRole('button', { name: '캐릭터 생성', exact: true }).click();
  await widget.waitForFunction(() => document.querySelector('.widget-pet-image')?.src.startsWith('data:image/png;base64,'));
  const generated = await petImage.getAttribute('src');
  await simple.click();
  await widget.locator('button[data-widget-mode="simple"]').waitFor();
  await verifyWidgetSize(dashboard, 320, 48);
  await character.click();
  await pet.waitFor();
  assert.equal(await petImage.getAttribute('src'), generated);
  await page.getByRole('button', { name: '기본 캐릭터로 복원', exact: true }).click();
  await widget.waitForFunction(src => document.querySelector('.widget-pet-image')?.getAttribute('src') === src, builtin);

  const sample = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const pen = canvas.getContext('2d');
    pen.fillStyle = '#589a76';
    pen.fillRect(16, 16, 224, 96);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  const imageFile = join(directory, '테스트 캐릭터.png');
  await writeFile(imageFile, Buffer.from(sample, 'base64'), { flag: 'wx' });
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: '이미지 가져오기', exact: true }).click(),
  ]);
  await chooser.setFiles(imageFile);
  await widget.waitForFunction(() => {
    const image = document.querySelector('.widget-pet-image');
    return image?.src.startsWith('data:image/png;base64,') && image.naturalWidth === 128 && image.naturalHeight === 64;
  });
  return petImage.getAttribute('src');
}

async function verifyCharacterPrompt(page, clipboardWrites) {
  const open = page.getByRole('button', { name: '이미지 생성 프롬프트', exact: true });
  await open.click();
  const description = page.getByRole('textbox', { name: '캐릭터 설명', exact: true });
  const preview = page.getByRole('textbox', { name: '생성 프롬프트', exact: true });
  const copy = page.getByRole('button', { name: '프롬프트 복사', exact: true });
  const copied = page.getByText('프롬프트를 복사했습니다.', { exact: true });
  assert.equal(await description.inputValue(), '');
  const defaultPrompt = await preview.inputValue();
  assert.match(defaultPrompt, /여우/u);
  assert.match(defaultPrompt, /투명/u);
  assert.match(defaultPrompt, /72/u);
  await copy.click();
  await copied.waitFor();

  const subject = '남색 목도리를 두른 흰 족제비';
  await description.fill(subject);
  await copied.waitFor({ state: 'hidden' });
  const customPrompt = await preview.inputValue();
  assert.ok(customPrompt.includes(subject));
  assert.notEqual(customPrompt, defaultPrompt);
  await copy.click();
  await copied.waitFor();
  assert.deepEqual((await clipboardWrites()).slice(-2), [defaultPrompt, customPrompt]);
  await open.click();
}

async function launchElectron(connectionFile, profile) {
  const executablePath = packagedExe ?? (await import('electron')).default;
  const launchArgs = ['--user-data-dir=' + profile];
  if (!packagedExe) launchArgs.push('.');
  const cwd = packagedExe ? dirname(profile) : root;
  const env = { ...process.env, AMATTA_CONNECTION_FILE: connectionFile };
  delete env.ELECTRON_RUN_AS_NODE;
  const application = await _electron.launch({
    executablePath, cwd, args: launchArgs,
    env, chromiumSandbox: true, timeout: 30000,
  });
  try {
    const appInfo = await application.evaluate(async ({ app }) => {
      await app.whenReady();
      return { profile: app.getPath('userData'), exe: app.getPath('exe'), appPath: app.getAppPath(),
        packaged: app.isPackaged, name: app.getName(), pid: process.pid };
    });
    assert.equal(relative(profile, appInfo.profile), '', '검증 전용 앱 프로필');
    assert.equal(relative(executablePath, appInfo.exe), '', '지정한 Electron 실행 파일');
    assert.equal(appInfo.packaged, Boolean(packagedExe));
    if (packagedExe) {
      assert.equal(appInfo.name, 'Amatta');
      const location = relative(join(dirname(packagedExe), 'resources'), appInfo.appPath);
      assert.ok(['app', 'app.asar'].includes(location), '배포 파일 안의 앱을 로드해야 합니다.');
    }
    const indexFile = join(appInfo.appPath, 'dist', 'index.html');
    let page;
    let widget;
    const deadline = Date.now() + 15000;
    while ((!page || !widget) && Date.now() < deadline) {
      for (const candidate of application.windows()) {
        if (candidate.isClosed()) continue;
        const url = URL.parse(candidate.url());
        if (url?.protocol !== 'file:' || relative(indexFile, fileURLToPath(url)) !== '') continue;
        if (!url.search) page = candidate;
        if (url.search === '?view=widget') widget = candidate;
      }
      if (!page || !widget) await delay(50);
    }
    assert.ok(page && widget, '대시보드와 위젯 창이 열려야 합니다.');
    const configuration = await application.evaluate(({ app, BrowserWindow }) => {
      const windows = BrowserWindow.getAllWindows();
      const top = windows.find(item => item.webContents.getURL().endsWith('?view=widget'));
      return {
        secured: windows.every(item => {
          const prefs = item.webContents.getLastWebPreferences();
          return prefs.sandbox && prefs.contextIsolation && !prefs.nodeIntegration;
        }), onTop: top.isAlwaysOnTop(), sandboxDisabled: app.commandLine.hasSwitch('no-sandbox'),
      };
    });
    assert.equal(configuration.secured, true);
    assert.equal(configuration.onTop, true);
    assert.equal(configuration.sandboxDisabled, false);
    return {
      page, widget, pid: appInfo.pid,
      widgetVisible: () => application.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().find(item => item.webContents.getURL().endsWith('?view=widget')).isVisible()),
      widgetLimits: () => application.evaluate(({ BrowserWindow }) => {
        const top = BrowserWindow.getAllWindows().find(item => item.webContents.getURL().endsWith('?view=widget'));
        return [top.getMinimumSize(), top.getMaximumSize()];
      }),
      resize: (width, height) => application.evaluate(({ BrowserWindow }, size) => {
        BrowserWindow.getAllWindows().find(item => item.webContents.getURL().endsWith('/index.html')).setSize(size.width, size.height);
      }, { width, height }),
      async captureClipboard() {
        // Exercise the real preload and IPC, isolating the OS clipboard write.
        const writes = await application.evaluateHandle(({ clipboard }) => {
          const values = [];
          clipboard.writeText = value => { values.push(value); };
          return values;
        });
        return async () => {
          try { return await writes.jsonValue(); }
          finally { await writes.dispose(); }
        };
      },
      closeWindow: async () => {
        const hidden = await application.evaluate(({ BrowserWindow }) => {
          const dashboard = BrowserWindow.getAllWindows().find(item => item.webContents.getURL().endsWith('/index.html'));
          dashboard.close();
          return !dashboard.isDestroyed() && !dashboard.isVisible();
        });
        assert.ok(hidden, '닫기 후 대시보드가 트레이에 유지됩니다.');
      },
      async reopenWindow() {
        await runFile(executablePath, launchArgs, { cwd, env, timeout: 10000, windowsHide: true });
        await page.waitForFunction(() => document.visibilityState === 'visible');
        const visible = await application.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows().some(item => item.isVisible() && item.webContents.getURL().endsWith('/index.html')));
        assert.ok(visible, '두 번째 실행이 같은 프로필의 기존 대시보드를 다시 표시합니다.');
      },
      close: () => application.close(),
    };
  } catch (error) {
    await application.close();
    throw error;
  }
}

async function launch(connectionFile, profile) {
  const dashboard = rendererOnly ? await launchRenderer(connectionFile, profile, root) : await launchElectron(connectionFile, profile);
  try {
    const { page } = dashboard;
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => console.error('화면 오류', error.message));
    page.on('console', message => {
      if (message.type() === 'error') console.error('렌더러 오류', message.text());
    });
    await page.evaluate(() => {
      document.addEventListener('securitypolicyviolation', event => {
        document.documentElement.dataset.blockedDirective = event.effectiveDirective;
      });
    });
    return dashboard;
  } catch (error) {
    await dashboard.close();
    throw error;
  }
}

async function verify() {
  const directory = await mkdtemp(join(tmpdir(), 'Amatta desktop '));
  const profile = join(directory, 'profile');
  const connection = join(directory, 'connection.json');
  const approval = { id: 'session-approval', path: 'C:\\Work\\Orchard' };
  const working = { id: 'session-working', path: approval.path };
  const orchardPath = 'C:/Work/Orchard';
  const ended = { id: 'session-ended', path: 'C:\\Work\\Field Notes' };
  let dashboard;
  let server;
  let stage = '연결 실패 화면';
  try {
    // An existing, unreadable connection allows exercising recovery with an external collector.
    await writeFile(connection, '{}', { flag: 'wx' });
    dashboard = await launch(connection, profile);
    let { page } = dashboard;
    await page.getByRole('heading', { name: '수집기에 연결할 수 없습니다' }).waitFor();
    await dashboard.widget.getByRole('button', { name: '수집기 연결 미확인 · 대시보드 열기' }).waitFor();
    await summaryIndicator(page, '관측 중인 세션 미확인').waitFor();
    await summaryIndicator(page, '확인 필요 미확인').waitFor();
    await page.getByRole('button', { name: '다시 연결' }).click();
    stage = '수집기 복구 및 빈 화면';
    await unlink(connection);
    server = spawn(process.execPath, [join(root, 'src/main/collector.mjs'), connection, 'synthetic'],
      { cwd: root, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    server.stderr.setEncoding('utf8').on('data', chunk => process.stderr.write(chunk));
    server.on('error', error => console.error('수집기 실행 오류', error.message));
    await page.getByRole('heading', { name: '연결된 세션이 없습니다' }).waitFor();
    await summaryIndicator(page, '관측 중인 세션 0개').waitFor();
    await summaryIndicator(page, '확인 필요 0개').waitFor();
    await dashboard.widget.getByRole('button', { name: '관측 중인 세션 0개, 확인 필요 0개 · 대시보드 열기' }).waitFor();
    await page.getByText('합성 데이터', { exact: true }).waitFor();
    await verifyDocumentFont(page);
    await assertAligned(page, ['.context-title', '.shell-empty h1']);
    await assertAligned(page, ['#session-list-title', '.sidebar-notice']);
    await screenshot(page, 'empty');

    stage = '동일 경로 세션 구분, 정렬 및 필터';
    await sendHook(connection, approval, 'UserPromptSubmit', { turn_id: 'turn-a' });
    await sendHook(connection, approval, 'PreToolUse', { turn_id: 'turn-a', tool_name: 'Bash', tool_use_id: 'call-a' });
    await sendHook(connection, approval, 'PermissionRequest', { turn_id: 'turn-a', tool_name: 'Bash' });
    await sendHook(connection, working, 'UserPromptSubmit', { turn_id: 'turn-b' });
    await sendHook(connection, ended, 'SessionEnd');
    const row = (session) => page.locator(`button[data-session-id="${session.id}"]`);
    const ids = () => page.locator('button[data-session-id]').evaluateAll(items => items.map(item => item.dataset.sessionId));
    await row(ended).waitFor();
    assert.deepEqual(await ids(), [approval.id, ended.id, working.id]);
    for (const [session, expectedPath] of [[approval, orchardPath], [working, orchardPath], [ended, 'C:/Work/Field Notes']]) {
      const pathLabel = row(session).locator('.session-path');
      assert.equal(await pathLabel.innerText(), expectedPath);
      assert.equal(await pathLabel.getAttribute('title'), expectedPath);
    }
    await row(approval).click();
    const detail = page.locator('#session-detail');
    await detail.getByText('승인 요청 발생 · 현재 대기 여부와 해소 여부 미확인', { exact: true }).waitFor();
    await firstFont(detail.getByRole('heading', { name: 'Orchard', exact: true }));
    await firstFont(page.getByLabel('세션 필터').getByRole('radio', { name: '전체', exact: true }));
    if (rendererOnly) await verifyKoreanGlyphs(page);
    const contentEdges = ['.context-title', '#detail-title', '#requests-heading', '#activity-heading', '#session-detail > [data-slot="separator"]'];
    const sidebarEdges = ['.sidebar-brand', '.sidebar-navigation', '#session-list-title', '.shell-filters', '.session-row', '.sidebar-footer'];
    const sidebarLabels = ['.wordmark > span:last-child', '.shell-navigation-item > span', '.sidebar-footer .shell-connection > span:nth-child(2)'];
    const rowLabels = ['.session-name-line strong', '.session-path', '.session-identity', '.session-event'];
    await assertAligned(page, contentEdges);
    await assertAligned(page, sidebarEdges);
    await assertAligned(page, sidebarLabels);
    await assertAligned(page, rowLabels);
    await screenshot(page, 'sessions');
    await dashboard.resize(800, 600);
    await page.waitForFunction(() => innerWidth <= 810);
    await assertAligned(page, contentEdges);
    await assertAligned(page, sidebarEdges);
    await assertAligned(page, sidebarLabels);
    await assertAligned(page, rowLabels);
    const fontSize = locator => locator.evaluate(element => getComputedStyle(element).fontSize);
    assert.equal(await fontSize(page.getByRole('button', { name: '세션', exact: true })), '14px');
    assert.equal(await fontSize(page.getByLabel('세션 필터').getByRole('radio', { name: '전체' })), '14px');
    assert.equal(await fontSize(row(approval).locator('[data-slot="badge"]')), '12px');
    assert.equal(await fontSize(row(approval).locator('time')), '12px');
    for (const panel of [page.locator('html'), page.getByLabel('세션 탐색'), page.locator('#workspace-content')]) {
      assert.ok(await panel.evaluate(element => element.scrollWidth <= element.clientWidth),
        '최소 창 너비에서 목록과 본문을 가로 스크롤 없이 표시');
    }
    for (const group of [page.getByLabel('세션 필터').getByRole('radio'), page.locator('.session-badge')]) {
      assert.ok(await group.evaluateAll(items => items.length > 0 && items.every(item => item.scrollWidth <= item.clientWidth)),
        '최소 창 너비에서 필터와 세션 상태 문구 전체를 표시');
    }
    await screenshot(page, 'compact');
    await page.getByRole('button', { name: '사이드바 접기' }).click();
    assert.equal(await row(approval).isVisible(), false);
    await detail.getByRole('heading', { name: 'Orchard' }).waitFor();
    const openSidebar = page.getByRole('button', { name: '사이드바 열기' });
    await openSidebar.focus();
    await openSidebar.press('Enter');
    await row(approval).waitFor();
    await dashboard.resize(1280, 840);
    await page.waitForFunction(() => innerWidth > 1000);
    stage = '관측 요약의 접근 가능한 이름, 마우스 및 키보드 툴팁';
    await verifySummaryTooltips(page);
    const copyButton = detail.getByRole('button', { name: '경로 복사' });
    const copyTooltip = page.getByRole('tooltip', { name: '경로 복사' });
    await copyButton.focus();
    await copyTooltip.waitFor();
    await copyButton.press('Escape');
    await copyTooltip.waitFor({ state: 'hidden' });
    await detail.getByText('감지 지원 범위', { exact: true }).click();
    await detail.getByText('승인 대기 판정', { exact: true }).waitFor();
    await detail.getByText('감지 지원 범위', { exact: true }).click();
    const filters = page.getByLabel('세션 필터', { exact: true });
    // A single-select Radix toggle group exposes its items as radio buttons.
    for (const [name, session] of [['확인 필요', approval], ['작업 중', working], ['종료', ended]]) {
      await filters.getByRole('radio', { name, exact: true }).click();
      await row(session).waitFor();
      assert.deepEqual(await ids(), [session.id]);
    }
    stage = '작은 위젯에서 필터 밖의 정확한 세션 열기';
    const widget = dashboard.widget;
    assert.equal(await widget.evaluate(() => typeof window.amatta), 'undefined', '위젯에 대시보드 API를 노출하지 않습니다.');
    assert.equal(await page.evaluate(() => typeof window.amattaWidget), 'undefined', '대시보드에 위젯 API를 노출하지 않습니다.');
    assert.ok(await widget.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
      document.documentElement.scrollHeight <= innerHeight), '위젯은 고정 창 안에 들어갑니다.');
    await widget.getByRole('button', { name: '관측 중인 세션 2개, 확인 필요 1개 · 세션 상세 열기' }).waitFor();
    await screenshot(widget, 'widget');
    await widget.getByRole('button').click();
    await detail.getByText(approval.id, { exact: true }).waitFor();
    await row(working).waitFor();
    stage = '세션 상세와 경로 복사';
    await row(working).click();
    await detail.getByText(working.id, { exact: true }).waitFor();
    await detail.getByText('관측된 요청이 없습니다.', { exact: true }).waitFor();
    assert.equal(await detail.getByText(orchardPath, { exact: true }).getAttribute('title'), orchardPath);
    const clipboardWrites = await dashboard.captureClipboard();
    await detail.getByRole('button', { name: '경로 복사' }).click();
    await detail.getByText('경로를 복사했습니다.', { exact: true }).waitFor();
    assert.deepEqual(await clipboardWrites(), [orchardPath]);

    stage = '설정 변경 및 저장';
    await page.getByRole('button', { name: '설정', exact: true }).click();
    await firstFont(page.locator('label[for="preference-paused"]'));
    await assertAligned(page, ['.context-title', '#settings-title', '#notifications-heading', '#collector-heading', 'label[for="preference-paused"]']);
    stage = '위젯 외형 전환·파일 가져오기·캐릭터 생성 및 실시간 모션';
    const importedCharacter = await verifyWidgetAppearance(dashboard, directory, connection, approval, working, ended);
    stage = '기본·사용자 이미지 생성 프롬프트 미리보기와 복사';
    await verifyCharacterPrompt(page, await dashboard.captureClipboard());
    stage = '알림 설정 변경 및 저장';
    await sendHook(connection, approval, 'Stop', { turn_id: 'turn-a', stop_hook_active: false });
    await widget.locator('[data-reaction="stop"]').waitFor();
    for (const [name, checked] of [['전체 알림 일시 정지', true], ['응답 종료 신호', false], ['알림 상세 요약', true]]) {
      const control = page.getByRole('switch', { name, exact: true });
      assert.equal(await control.isChecked(), !checked);
      await control.focus();
      await control.press('Space');
      await page.getByRole('switch', { name, checked, disabled: false, exact: true }).waitFor({ state: 'attached' });
    }
    await summaryIndicator(page, '알림 일시 정지 켬').waitFor();
    await widget.locator('[data-reaction="idle"]').waitFor();
    await screenshot(page, 'settings');
    assert.equal(await page.locator('html').getAttribute('data-blocked-directive'), null,
      '내장 화면의 상호작용이 콘텐츠 보안 정책에 의해 차단됨');

    stage = '창을 닫은 동안 수집 후 재실행';
    await dashboard.closeWindow();
    await sendHook(connection, working, 'Stop', { turn_id: 'turn-b', stop_hook_active: false });
    if (!rendererOnly) {
      // Closing the native dashboard keeps both the monitor and the widget alive.
      await waitForBridgeState(() => widget.evaluate(() => window.amattaWidget.readState()),
        state => state.target?.nativeSessionId === working.id, '종료 신호를 보낸 세션이 위젯에 반영되어야 합니다.');
      await widget.getByRole('button').click();
      await detail.getByText(working.id, { exact: true }).waitFor();
    }
    await dashboard.close();
    dashboard = null;
    dashboard = await launch(connection, profile);
    page = dashboard.page;
    await row(working).click();
    await page.locator('#session-detail').getByText('응답 종료 신호 · 현재 진행 여부 미확인', { exact: true }).waitFor();
    assert.equal((await ids())[0], working.id);
    await page.getByLabel('세션 필터').getByRole('radio', { name: '작업 중', exact: true }).click();
    await page.getByRole('heading', { name: '필터에 맞는 세션이 없습니다' }).waitFor();
    await page.getByRole('button', { name: '전체 보기', exact: true }).click();
    await row(working).waitFor();
    await page.getByRole('button', { name: '설정', exact: true }).click();
    await page.getByRole('radio', { name: '캐릭터형', checked: true, exact: true }).waitFor();
    await dashboard.widget.waitForFunction(src =>
      document.querySelector('.widget-pet-image')?.getAttribute('src') === src &&
      document.querySelector('[data-widget-mode="character"]')?.dataset.reaction === 'idle', importedCharacter);
    await page.getByRole('switch', { name: '전체 알림 일시 정지', checked: true }).waitFor({ state: 'attached' });
    await summaryIndicator(page, '알림 일시 정지 켬').waitFor();
    assert.equal(await page.getByRole('switch', { name: '응답 종료 신호', exact: true }).isChecked(), false);
    assert.equal(await page.getByRole('switch', { name: '알림 상세 요약', exact: true }).isChecked(), true);
    stage = '세션별 요약·상세 분리와 보관 한도 표시';
    await verifyRetainedDetail(page, connection, working);
    stage = '같은 ID를 가진 Codex·Claude Code 세션의 도구 필터와 상세';
    await verifyToolFilter(page, connection, working);
    if (!rendererOnly) {
      stage = '전용 프로필에서 앱 자체 수집기 시작·종료와 두 번째 실행';
      await dashboard.close();
      dashboard = null;
      const ownedConnection = join(directory, '앱 소유', 'connection.json');
      dashboard = await launch(ownedConnection, profile);
      await dashboard.page.getByRole('heading', { name: '연결된 세션이 없습니다' }).waitFor();
      const owner = JSON.parse(await readFile(ownedConnection, 'utf8'));
      assert.equal(owner.pid, dashboard.pid, '앱 프로세스가 이 연결 파일을 소유합니다.');
      await sendHook(ownedConnection, working, 'UserPromptSubmit', { turn_id: 'owned-turn' });
      await dashboard.page.locator('#session-detail').getByText(working.id, { exact: true }).waitFor();
      await dashboard.closeWindow();
      await dashboard.reopenWindow();
      await dashboard.close();
      dashboard = null;
      await assert.rejects(stat(ownedConnection), { code: 'ENOENT' });
      assert.ok((await stat(connection)).isFile(), '외부 수집기의 연결 파일을 유지합니다.');

      stage = '손상된 설정에서 알림 상태 미확인·위젯 숨김 및 원본 복원';
      const settingsFile = join(profile, 'settings.json');
      const saved = await readFile(settingsFile);
      const damaged = '{"paused":true,';
      await writeFile(settingsFile, damaged);
      dashboard = await launch(connection, profile);
      await summaryIndicator(dashboard.page, '알림 일시 정지 미확인').waitFor();
      await dashboard.page.getByRole('button', { name: '설정', exact: true }).click();
      await dashboard.page.getByText('설정을 읽지 못했습니다.', { exact: true }).waitFor();
      assert.equal(await dashboard.widgetVisible(), false);
      assert.equal(await readFile(settingsFile, 'utf8'), damaged);
      await writeFile(settingsFile, saved);
      await dashboard.page.getByRole('button', { name: '설정 다시 읽기' }).click();
      await dashboard.page.getByRole('switch', { name: '전체 알림 일시 정지', checked: true }).waitFor();
      assert.equal(await dashboard.widgetVisible(), false, '설정 재조회만으로 숨긴 위젯을 다시 표시하지 않습니다.');
    }
    console.log(label + ' 통과 · 연결 복구, 위젯·세션 이동, 캐릭터 생성·가져오기·복원, 기본·미열람 반복 모션, 세션별 열람·동작 줄이기, 설정 저장 및 재실행, 단건 상세·보관 한도 표시');
  } catch (error) {
    console.error(label + ' 검증 실패 구간', stage);
    throw error;
  } finally {
    try {
      if (dashboard) await dashboard.close();
    } finally {
      if (server && server.exitCode === null && server.signalCode === null) {
        const closed = once(server, 'close', { signal: AbortSignal.timeout(8000) });
        server.kill();
        await closed;
      }
      await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  }
}

await verify();
