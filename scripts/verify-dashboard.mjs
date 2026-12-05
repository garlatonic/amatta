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
  return page.getByRole('region', { name: '세션 요약' }).getByRole('img', { name, exact: true });
}

async function verifySignalColor(locator, expected) {
  const color = await locator.evaluate(element => getComputedStyle(element).color);
  const [, red, green, blue] = /^rgb\((\d+), (\d+), (\d+)\)$/u.exec(color)?.map(Number) ?? [];
  assert.ok(expected === 'amber' ? red > green && green > blue : green > red && green > blue,
    `${locator}의 표시 색상은 ${expected}여야 합니다. 실제 값은 ${color}입니다.`);
}

async function verifySessionBadge(row, label, dotColorToken) {
  const badge = row.locator('.session-badge').filter({ hasText: label });
  const dot = badge.locator('[data-status-dot][aria-hidden="true"]');
  await dot.waitFor();
  assert.equal(await badge.innerText(), label);
  const readColors = () => dot.evaluate((point, dotToken) => {
    const badge = point.closest('.session-badge');
    const base = getComputedStyle(badge);
    const dotStyle = getComputedStyle(point);
    // CSS variables can use hex values while computed colors are returned as RGB.
    const canvas = document.createElement('canvas').getContext('2d');
    const normalize = value => {
      if (!value.trim()) throw new Error('배지 테마 색상이 설정되지 않았습니다.');
      canvas.fillStyle = value;
      return canvas.fillStyle;
    };
    return [
      [base.color, '--foreground'], [base.backgroundColor, '--background'],
      [base.borderTopColor, '--border'], [dotStyle.backgroundColor, dotToken],
    ].map(([actual, token]) => [normalize(actual), normalize(base.getPropertyValue(token)), token]);
  }, dotColorToken);
  // A theme change can replace an in-flight transition. Check the rendered result.
  await waitForBridgeState(readColors, colors => colors.every(([actual, expected]) => actual === expected),
    label + ' 배지의 글자·배경·테두리·상태 점 색상이 테마와 일치해야 합니다.');
}

async function verifySummaryTooltips(page) {
  await page.bringToFront();
  await page.locator('#session-detail').focus();
  await page.getByRole('tooltip').waitFor({ state: 'hidden' });
  const indicators = [
    { name: '세션 2개', text: '2' },
    { name: '작업 중 1개', text: '1' },
    { name: '확인 필요 1개', text: '1' },
    { name: '알림 일시 정지 안 함', text: '' },
  ].map(({ name, text }) => ({
    name, text, trigger: summaryIndicator(page, name),
    tooltip: page.getByRole('tooltip', { name: new RegExp('^' + name + '\\s*\\S') }),
  }));
  for (const { name, text, trigger, tooltip } of indicators) {
    assert.equal((await trigger.innerText()).trim(), text);
    // Leave the previous trigger before entering its neighbour after Escape.
    await page.locator('#detail-title').hover();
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

async function verifySidebar(page, sessionId) {
  const sidebar = page.getByLabel('세션 탐색');
  const toggle = page.locator('[data-sidebar-trigger]');
  const sessions = sidebar.getByRole('button', { name: '세션', exact: true });
  const settings = sidebar.getByRole('button', { name: '설정', exact: true });
  const workingFilter = sidebar.getByRole('radio', { name: '작업 중' });
  const detail = page.locator('#session-detail');
  await workingFilter.click();
  await detail.getByText(sessionId, { exact: true }).waitFor();
  const capabilities = detail.getByRole('button', { name: '감지할 수 있는 항목' });
  await capabilities.click();
  await page.locator('#workspace-content').evaluate(element => { element.scrollTop = 0; });

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const expandedWidth = (await sidebar.boundingBox()).width;
  const main = page.getByRole('main');
  const mainWidth = (await main.boundingBox()).width;
  await Promise.all([
    page.waitForFunction(({ expandedWidth, mainWidth }) => {
      const width = document.querySelector('.session-sidebar').getBoundingClientRect().width;
      return width > 70 && width < expandedWidth - 1 && document.querySelector('main').clientWidth > mainWidth + 1;
    }, { expandedWidth, mainWidth }, { timeout: 5000 }),
    toggle.click(),
  ]);
  await page.waitForFunction(() => {
    const rail = document.querySelector('.session-sidebar');
    return rail.offsetWidth === 60 && rail.getAnimations().length === 0;
  });
  const rail = await sidebar.boundingBox();
  const railWidth = rail.width;
  assert.ok(railWidth > 0 && Math.abs((await main.boundingBox()).width - mainWidth - expandedWidth + railWidth) <= 1,
    '접힌 레일 옆에서 본문이 확보한 너비만큼 넓어집니다.');
  for (const button of [toggle, sessions, settings]) {
    const target = await button.boundingBox();
    const icon = await button.locator('svg').boundingBox();
    const targetX = target.x + target.width / 2;
    const iconX = icon.x + icon.width / 2;
    const iconY = icon.y + icon.height / 2;
    const label = await button.getAttribute('aria-label');
    assert.ok(Math.abs(targetX - rail.x - railWidth / 2) <= 1, label + ' 버튼이 레일 중앙에 있어야 합니다.');
    assert.ok(Math.abs(iconX - targetX) <= 1 && Math.abs(iconY - target.y - target.height / 2) <= 1,
      label + ' 아이콘이 버튼 중앙에 있어야 합니다.');
  }
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(await capabilities.getAttribute('aria-expanded'), 'true', '열어 둔 상세 내용이 유지됩니다.');
  await detail.getByText(sessionId, { exact: true }).waitFor();
  await sidebar.getByRole('radio').first().waitFor({ state: 'hidden' });
  await page.keyboard.press('Escape');
  await screenshot(page, 'sidebar-collapsed');

  await sessions.focus();
  await page.keyboard.press('Tab');
  assert.ok(await settings.evaluate(element => element === document.activeElement), '숨은 필터와 세션 행을 건너뜁니다.');
  await page.keyboard.press('Enter');
  await main.locator('#settings-title').waitFor();
  await page.getByRole('button', { name: '사이드바 열기' }).waitFor();
  const content = page.locator('#workspace-content');
  const scrollPosition = await content.evaluate(element => {
    element.scrollTop = 64;
    return element.scrollTop;
  });
  assert.ok(scrollPosition > 0, '설정 본문을 스크롤한 상태에서 검증합니다.');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  try {
    await toggle.press('Enter');
    await main.locator('#settings-title').waitFor();
    assert.equal((await sidebar.boundingBox()).width, expandedWidth, '동작 줄이기에서는 즉시 펼칩니다.');
    assert.equal(await content.evaluate(element => element.scrollTop), scrollPosition, '펼쳐도 설정의 스크롤 위치가 유지됩니다.');
    await toggle.press('Enter');
    assert.equal((await sidebar.boundingBox()).width, railWidth, '동작 줄이기에서는 즉시 접습니다.');
    assert.equal(await content.evaluate(element => element.scrollTop), scrollPosition, '접어도 설정의 스크롤 위치가 유지됩니다.');
    await sessions.click();
    await detail.getByText(sessionId, { exact: true }).waitFor();
    await toggle.press('Enter');
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    assert.ok(await workingFilter.isChecked(), '다시 열면 선택한 필터가 유지됩니다.');
    await sidebar.getByRole('radio', { name: '전체' }).click();
  } finally {
    await page.emulateMedia({ reducedMotion: null });
  }
}

async function verifyTitleBar(dashboard) {
  const { page } = dashboard;
  const bar = page.getByRole('banner', { name: '창 제목 표시줄' });
  const trigger = name => bar.getByRole('menuitem', { name, exact: true });
  const item = name => page.getByRole('menu').getByRole('menuitem', { name, exact: true });
  const back = bar.getByRole('button', { name: '뒤로 가기' });
  const forward = bar.getByRole('button', { name: '앞으로 가기' });
  assert.deepEqual(await bar.getByRole('menuitem').allTextContents(), ['파일', '편집', '보기', '도움말']);
  assert.ok(await back.isDisabled() && await forward.isDisabled());
  if (!rendererOnly) {
    const layout = await bar.evaluate(header => {
      const controls = header.querySelector('.titlebar-controls');
      const safe = navigator.windowControlsOverlay.getTitlebarAreaRect();
      return { overlay: navigator.windowControlsOverlay.visible,
        right: controls.getBoundingClientRect().right, safeRight: safe.right,
        end: header.getBoundingClientRect().right, viewport: innerWidth,
        dividerY: header.getBoundingClientRect().bottom - parseFloat(getComputedStyle(header).borderBottomWidth),
        nativeBottom: safe.bottom,
        drag: getComputedStyle(header).getPropertyValue('app-region'),
        click: getComputedStyle(controls).getPropertyValue('app-region') };
    });
    assert.ok(layout.overlay && layout.right <= layout.safeRight, 'Windows 창 버튼을 위한 공간을 남깁니다.');
    assert.ok(Math.abs(layout.end - layout.viewport) < 1 && layout.dividerY >= layout.nativeBottom,
      '창 버튼 바로 아래까지 제목 표시줄의 구분선이 이어져야 합니다. ' + JSON.stringify(layout));
    assert.deepEqual([layout.drag, layout.click], ['drag', 'no-drag']);
    const line = await page.screenshot({ clip: { x: 0, y: Math.floor(layout.dividerY) - 1, width: Math.floor(layout.end), height: 4 }, scale: 'device' });
    const continuous = await bar.evaluate(async (header, { pixels, safeRight }) => {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(pixels)], { type: 'image/png' }));
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(bitmap, 0, 0);
      const image = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
      ctx.fillStyle = getComputedStyle(header).borderBottomColor;
      ctx.fillRect(0, 0, 1, 1);
      const expected = ctx.getImageData(0, 0, 1, 1).data;
      bitmap.close();
      const samples = [safeRight - 8, safeRight + 8, innerWidth - 12]
        .map(x => Math.floor(x * canvas.width / Math.floor(header.getBoundingClientRect().width)));
      return Array.from({ length: image.height }, (_, y) => y).some(y => samples.every(x =>
        [0, 1, 2].every(c => Math.abs(image.data[4 * (y * image.width + x) + c] - expected[c]) <= 3)));
    }, { pixels: [...line], safeRight: layout.safeRight });
    assert.ok(continuous, '창 제어 영역 양쪽에서 같은 색의 하단 구분선을 그립니다.');
  }
  await trigger('파일').press('ArrowDown');
  await item('설정').click();
  await page.locator('#settings-title').waitFor();
  if (!rendererOnly) {
    await page.getByRole('radio', { name: '캐릭터형', exact: true }).click();
    await page.getByRole('button', { name: '이미지 생성 프롬프트', exact: true }).click();
    const description = page.getByRole('textbox', { name: '캐릭터 설명', exact: true });
    await dashboard.focusDashboard();
    await page.waitForFunction(() => document.hasFocus());
    await description.fill('테스트 여우');
    await trigger('편집').click();
    await item('모두 선택').click();
    await page.waitForFunction(() => {
      const input = document.querySelector('#character-description');
      return document.activeElement === input && input.selectionStart === 0 && input.selectionEnd === input.value.length;
    });
    await page.getByRole('radio', { name: '심플형', exact: true }).click();
    await description.waitFor({ state: 'detached' });
  }
  await back.click();
  await page.getByRole('heading', { name: '아직 연결된 세션이 없어요' }).waitFor();
  assert.ok(await back.isDisabled());
  await forward.click();
  await page.locator('#settings-title').waitFor();
  assert.ok(await forward.isDisabled());
  await trigger('도움말').click();
  await item('Amatta 사용 안내').waitFor();
  await page.keyboard.press('Escape');
  await trigger('보기').click();
  await item('사이드바 접기').click();
  await bar.getByRole('button', { name: '사이드바 열기' }).click();
  await back.click();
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

async function verifyToolFilter({ page, widget }, connection, working) {
  await page.evaluate(() => window.amatta.writeSettings({ paused: false }));
  await sendHook(connection, working, 'Elicitation', { prompt_id: 'claude-prompt' }, 'claude-code');
  await widget.locator('[data-widget-speech="request"][data-tone="input"]').filter({ hasText: '입력 요청' }).waitFor();
  await page.evaluate(() => window.amatta.writeSettings({ paused: true }));
  const filter = page.getByLabel('도구 필터', { exact: true });
  const detail = page.locator('#session-detail');
  await filter.getByRole('radio', { name: 'Claude Code', exact: true }).click();
  await detail.getByRole('note').getByText('입력 요청', { exact: true }).waitFor();
  await verifySessionBadge(page.locator('button[data-tool-id="claude-code"]'), '입력 요청', '--attention-dot');
  assert.deepEqual(await page.locator('button[data-session-id]').evaluateAll(rows => rows.map(row => row.dataset.toolId)), ['claude-code']);
  await filter.getByRole('radio', { name: 'Codex CLI', exact: true }).click();
  await page.locator('button[data-tool-id="codex"][data-session-id="' + working.id + '"]').click();
  await detail.getByRole('note').getByText('응답 종료 신호', { exact: true }).waitFor();
}

async function verifySidebarTime(page, connection, session) {
  // A child event updates the last receipt without changing the parent's state.
  await sendHook(connection, session, 'PreToolUse', { agent_id: 'time-check', turn_id: 'turn-b', tool_name: 'Bash' });
  const { sessions } = await page.evaluate(() => window.amatta.readState());
  const summary = sessions.find(item => item.toolId === 'codex' && item.nativeSessionId === session.id);
  const received = Date.parse(summary.lastReceivedAt);
  assert.ok(received > Date.parse(summary.lastObservedAt));
  const row = page.locator('button[data-tool-id="codex"][data-session-id="' + session.id + '"]');
  const time = row.locator('time[datetime="' + summary.lastReceivedAt + '"]');
  await time.waitFor();
  const detail = page.locator('#session-detail');
  for (const [elapsed, expected] of [[59_999, '방금'], [60_000, '1분 전'], [3_600_000, '1시간 전'], [86_400_000, '1일 전']]) {
    await page.clock.setFixedTime(received + elapsed);
    await row.getByText(expected, { exact: true }).waitFor();
    assert.equal(await time.innerText(), expected);
  }
  const absoluteTime = await detail.getByText('마지막 수신', { exact: true }).locator('+ dd').innerText();
  assert.match(absoluteTime, /\d{2}:\d{2}:\d{2}/u);
  assert.equal(await time.getAttribute('title'), '마지막 수신 ' + absoluteTime);
  assert.equal(await page.getByText('오래된 상태 정보', { exact: true }).count(), 0);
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
  assert.equal(await detail.getByText('보관 한도로 일부 요청의 상태를 확인할 수 없어요.', { exact: true }).count(), 0);
  await page.locator('button[data-session-id="' + sample.id + '"]').click();
  await detail.getByText(sample.id, { exact: true }).waitFor();
  await detail.getByText('최근 기록만 표시', { exact: true }).waitFor();
  await detail.getByText('보관 한도로 일부 요청의 상태를 확인할 수 없어요.', { exact: true }).waitFor();
  await detail.getByRole('heading', { name: '요청 기록 128' }).waitFor();
  assert.equal(await detail.getByText(working.id, { exact: true }).count(), 0);
}

async function verifyWorkingDots(label) {
  const dots = label.locator('[data-working-dots]');
  assert.equal(await dots.textContent(), '...');
  const frames = await dots.evaluate(element => {
    const points = [...element.children];
    const animations = points.map(point => point.getAnimations()[0]);
    if (animations.some(animation => !animation || animation.effect.getTiming().iterations !== Infinity)) {
      throw new Error('작업 중 점이 각각 반복되어야 합니다.');
    }
    const times = animations.map(animation => animation.currentTime);
    try {
      return [200, 600, 1000, 1400, 1800].map(time => {
        for (const animation of animations) animation.currentTime = time;
        const bounds = element.closest('[data-widget-working], [data-widget-speech]').getBoundingClientRect();
        return { opacity: points.map(point => Number(getComputedStyle(point).opacity)), x: bounds.x, width: bounds.width };
      });
    } finally {
      animations.forEach((animation, index) => { animation.currentTime = times[index]; });
    }
  });
  assert.deepEqual(frames.map(frame => frame.opacity), [[0, 0, 0], [1, 0, 0], [1, 1, 0], [1, 1, 1], [0, 0, 0]]);
  assert.ok(frames.every(frame => frame.x === frames[0].x && frame.width === frames[0].width),
    '점이 늘어나는 동안 작업 중 문구의 위치와 너비가 유지되어야 합니다.');
}

async function verifyMotionCycle(widget, pose, duration) {
  const selector = '[data-pose="' + pose + '"] .widget-pet-image';
  // Wait for a second real iteration. A one-shot animation or one reset by each poll cannot pass.
  await widget.waitForFunction(selector => {
    const animation = document.querySelector(selector)?.getAnimations()[0];
    return animation?.effect.getComputedTiming().currentIteration >= 1;
  }, selector, { timeout: duration + 6500, polling: 80 }).catch(async error => {
    const observed = await widget.evaluate(selector => {
      const pet = document.querySelector('[data-widget-mode]');
      const sprite = document.querySelector(selector)?.parentElement ?? document.querySelector('.widget-pet-sprite');
      const animation = sprite?.querySelector('img').getAnimations()[0];
      return { visibility: document.visibilityState, focused: document.hasFocus(), reaction: pet?.dataset.reaction,
        pose: sprite?.dataset.pose, reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
        frames: sprite?.dataset.frames, playback: animation?.playState, time: animation?.currentTime,
        iteration: animation?.effect?.getComputedTiming().currentIteration };
    }, selector);
    throw new Error('위젯 반복 확인 실패 · ' + pose + ' · ' + JSON.stringify(observed), { cause: error });
  });
  const cycle = await widget.locator(selector).evaluate(image => {
    const viewport = image.parentElement;
    const fox = viewport.dataset.frames === 'fox';
    const bounds = viewport.getBoundingClientRect();
    const animation = image.getAnimations()[0];
    const time = animation.currentTime;
    const { duration: measuredDuration, iterations } = animation.effect.getTiming();
    const duration = Math.round(measuredDuration);
    const columns = new Set();
    const rows = new Set();
    let aligned = true;
    let previousColumn;
    let lastChange = 0;
    try {
      for (let sample = 0; sample < duration; sample += 10) {
        animation.currentTime = sample;
        const frame = image.getBoundingClientRect();
        const column = (bounds.left - frame.left) / bounds.width;
        const row = (bounds.top - frame.top) / bounds.height;
        aligned &&= Math.abs(column - Math.round(column)) < 0.001 &&
          Math.abs(row - Math.round(row)) < 0.001 &&
          Math.abs(frame.width / bounds.width - (fox ? 4 : 6)) < 0.001 &&
          Math.abs(frame.height / bounds.height - (fox ? 8 : 4)) < 0.001 &&
          getComputedStyle(image).transform === 'none' && getComputedStyle(viewport).transform === 'none';
        const frameColumn = Math.round(column);
        if (frameColumn !== previousColumn) lastChange = sample;
        previousColumn = frameColumn;
        columns.add(frameColumn);
        rows.add(Math.round(row));
      }
    } finally {
      animation.currentTime = time;
    }
    return { duration, fox, repeats: iterations === Infinity, aligned, rows: [...rows], columns: [...columns].sort(),
      finalRest: duration - lastChange };
  });
  assert.equal(cycle.duration, duration);
  assert.ok(cycle.repeats);
  assert.ok(cycle.aligned, '각 프레임이 위젯의 같은 영역에 온전히 표시되어야 합니다.');
  assert.deepEqual(cycle.columns, cycle.fox ? [0, 1, 2, 3] : [0, 1, 2, 3, 4, 5]);
  const poses = cycle.fox ? ['idle', 'working', 'sulking', 'approval', 'input', 'stop', 'error', 'sleepy']
    : ['idle', 'request', 'stop', 'working'];
  assert.deepEqual(cycle.rows, [poses.indexOf(pose)]);
  if (['request', 'approval', 'input', 'stop', 'sulking'].includes(pose)) {
    assert.ok(cycle.finalRest >= duration * 0.74, '알림 동작 뒤 주기의 약 3/4 동안 마지막 자세가 유지되어야 합니다.');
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

async function verifyWidgetOnPrimary(dashboard) {
  await waitForBridgeState(dashboard.widgetVisible, visible => visible, '주 화면에 위젯이 표시되어야 합니다.');
  const area = await dashboard.primaryWorkArea();
  const bounds = await dashboard.widgetBounds();
  assert.ok(Math.abs(bounds.x + bounds.width / 2 - area.x - area.width / 2) <= 1 &&
    Math.abs(bounds.y - area.y - 8) <= 1, '위젯은 주 모니터 작업 영역의 상단 중앙에 있어야 합니다.');
}

async function verifyStars(pet, color) {
  const stars = pet.locator('[data-widget-sparkles="' + color + '"] .widget-pet-star');
  const styles = await stars.evaluateAll(stars => stars.map(star => {
    const css = getComputedStyle(star);
    const animation = star.getAnimations()[0];
    return { rgb: css.backgroundColor.match(/\d+/gu).map(Number), delay: css.animationDelay,
      repeats: animation?.effect.getTiming().iterations === Infinity,
      opacityLevels: new Set(animation?.effect.getKeyframes().map(frame => frame.opacity)).size };
  }));
  assert.equal(styles.length, 3);
  assert.equal(new Set(styles.map(star => star.delay)).size, 3);
  for (const { rgb: [r, g, b], repeats, opacityLevels } of styles) {
    assert.ok(color === 'amber' ? r > g && g > b : g > r && g > b, '반응마다 지정한 별 색상이 적용되어야 합니다.');
    assert.ok(repeats && opacityLevels > 1, '별의 밝기가 반복해서 변해야 합니다.');
  }
}

async function verifyUnseenReactions(dashboard, connection, approval, working, ended) {
  const { page, widget } = dashboard;
  const pet = widget.locator('[data-widget-mode="character"]');
  const detail = page.locator('#session-detail');
  const unreadDot = session => page.locator('button[data-session-id="' + session.id + '"]').getByRole('img', { name: '읽지 않은 알림' });
  const reaction = kind => widget.locator('[data-reaction="' + kind + '"]').waitFor();
  const target = (kind, session) => waitForBridgeState(
    () => widget.evaluate(() => window.amattaWidget.readState()),
    state => state.reaction === kind && state.target?.nativeSessionId === session.id,
    '위젯에 대상 세션의 반응이 도착해야 합니다.',
  );
  const settings = page.getByRole('button', { name: '설정', exact: true });
  await widget.bringToFront();
  await widget.emulateMedia({ reducedMotion: 'no-preference' });
  await sendHook(connection, approval, 'PostToolUse', { turn_id: 'turn-a-initial', tool_name: 'Bash', tool_use_id: 'call-a' });
  const running = pet.locator('[data-widget-speech="working"]');
  await running.filter({ hasText: '작업중... (2개)' }).waitFor();
  await verifyWorkingDots(running);
  await verifyMotionCycle(widget, 'working', 960);
  await widget.emulateMedia({ reducedMotion: 'reduce' });
  await running.waitFor();
  assert.deepEqual(await running.locator('[data-working-dots] > span').evaluateAll(points =>
    points.map(point => getComputedStyle(point).opacity)), ['1', '1', '1']);
  assert.equal(await pet.locator('[data-pose="working"]').count(), 1);
  assert.equal(await pet.evaluate(element => element.getAnimations({ subtree: true }).length), 0);
  await widget.emulateMedia({ reducedMotion: 'no-preference' });

  await sendHook(connection, approval, 'Stop', { turn_id: 'turn-a-initial', stop_hook_active: false });
  await target('stop', approval);
  await pet.locator('[data-widget-speech="stop"] .widget-parallel-work').filter({ hasText: /^작업 중 1개$/u }).waitFor();
  await screenshot(widget, 'widget-parallel-work', { omitBackground: true, scale: 'css' });
  await sendHook(connection, approval, 'UserPromptSubmit', { turn_id: 'turn-a' });
  await running.filter({ hasText: '작업중... (2개)' }).waitFor();
  await sendHook(connection, approval, 'Stop', { turn_id: 'turn-a', stop_hook_active: false });
  await target('stop', approval);
  await pet.click();
  await detail.getByText(approval.id, { exact: true }).waitFor();
  await reaction('idle');
  await settings.click();
  await sendHook(connection, approval, 'PermissionRequest', { turn_id: 'turn-a', tool_name: 'Bash' });
  await target('request', approval);
  await pet.locator('[data-pose="approval"]').waitFor();
  await pet.locator('[data-widget-speech="request"] .widget-parallel-work').waitFor();
  assert.ok((await widget.evaluate(() => window.amattaWidget.readState())).workingCount > 0,
    '다른 세션이 작업 중이어도 요청을 먼저 표시합니다.');
  assert.equal(await running.count(), 0);

  await summaryIndicator(page, '확인 필요 1개').waitFor();
  await sendHook(connection, approval, 'PostToolUse', { turn_id: 'turn-a', tool_name: 'Bash', tool_use_id: 'call-a-resumed' });
  await summaryIndicator(page, '확인 필요 0개').waitFor();
  await unreadDot(approval).waitFor();
  await running.waitFor();
  await pet.locator('[data-pose="working"]').waitFor();
  assert.equal(await pet.locator('[data-widget-sparkles="amber"]').count(), 0,
    '승인 표시가 사라지면 상세를 열지 않아도 여우가 작업 중 동작으로 돌아갑니다.');

  await page.bringToFront();
  await page.locator('button[data-session-id="' + ended.id + '"]').click();
  await detail.getByText(ended.id, { exact: true }).waitFor();
  await sendHook(connection, approval, 'PermissionRequest', { turn_id: 'turn-a', tool_name: 'Bash' });
  await target('request', approval);
  await sendHook(connection, working, 'Stop', { turn_id: 'turn-b', stop_hook_active: false });
  await target('request', approval);
  await unreadDot(approval).waitFor();
  await unreadDot(working).waitFor();
  await verifyMotionCycle(widget, 'approval', 2144);
  const speech = pet.locator('[data-widget-speech="request"]');
  assert.match(await speech.innerText(), /승인 요청/u);
  await verifyStars(pet, 'amber');
  assert.ok(await speech.evaluate(bubble => {
    const b = bubble.getBoundingClientRect();
    const p = document.querySelector('.widget-pet-sprite').getBoundingClientRect();
    return b.top >= 0 && b.left >= 0 && b.right <= innerWidth && b.bottom <= p.top;
  }), '말풍선 전체가 캐릭터 위에 보여야 합니다.');
  if (screenshotDir) {
    await pet.evaluate(button => button.blur());
    const animation = await pet.locator('.widget-pet-image').evaluateHandle(image => image.getAnimations()[0]);
    try {
      await animation.evaluate(a => { a.pause(); a.currentTime = 360; });
      await screenshot(widget, 'widget-pet-bubble', { animations: 'allow', omitBackground: true, scale: 'css' });
    } finally {
      await animation.evaluate(a => a.play());
      await animation.dispose();
    }
  }
  await pet.click();
  await detail.getByText(approval.id, { exact: true }).waitFor();
  await target('stop', working);
  await unreadDot(approval).waitFor({ state: 'detached' });
  await unreadDot(working).waitFor();
  await verifyMotionCycle(widget, 'stop', 2048);
  await page.evaluate(() => window.amatta.writeTheme('dark'));
  await verifyThemeApplied(dashboard, 'dark');
  await verifyStars(pet, 'green');
  assert.equal(await widget.locator('body').evaluate(e => getComputedStyle(e).backgroundColor), 'rgba(0, 0, 0, 0)');
  await screenshot(widget, 'widget-stop-dark', { omitBackground: true, scale: 'css' });
  await page.evaluate(() => window.amatta.writeWidgetAppearance({ mode: 'simple' }));
  await verifySignalColor(summaryIndicator(page, '확인 필요 2개'), 'amber');
  await verifySignalColor(widget.getByText('확인 필요 2', { exact: true }), 'amber');
  await verifySessionBadge(page.locator('button[data-session-id="' + approval.id + '"]'), '승인 요청', '--attention-dot');
  await verifySessionBadge(page.locator('button[data-session-id="' + working.id + '"]'), '응답 종료 신호', '--review-dot');
  await page.evaluate(() => window.amatta.writeTheme('light'));
  await verifyThemeApplied(dashboard, 'light');
  await sendHook(connection, approval, 'Interrupt', { turn_id: 'turn-a' });
  await verifySignalColor(summaryIndicator(page, '확인 필요 1개'), 'green');
  await verifySignalColor(widget.getByText('확인 필요 1', { exact: true }), 'green');
  await page.evaluate(() => window.amatta.writeWidgetAppearance({ mode: 'character' }));
  await waitForBridgeState(() => widget.evaluate(() => window.amattaWidget.readState()),
    state => state.attentionCount === 1 && state.requestCount === 0 && state.reaction === 'stop',
    '아직 읽지 않은 종료 알림만 남아야 합니다.');
  await pet.click();
  await detail.getByText(working.id, { exact: true }).waitFor();
  await reaction('idle');
  await unreadDot(working).waitFor({ state: 'detached' });
  await pet.locator('[data-widget-speech="idle"]').getByText('대기', { exact: true }).waitFor();
  await verifyMotionCycle(widget, 'idle', 3200);
  await verifySignalColor(detail.getByRole('note').getByText('응답 종료 신호', { exact: true }), 'green');
  await verifySessionBadge(page.locator('button[data-session-id="' + working.id + '"]'), '응답 종료 신호', '--review-dot');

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
  const image = pet.locator('.widget-pet-image');
  assert.equal(await pet.locator('[data-widget-sparkles="amber"] .widget-pet-star').count(), 3);
  assert.equal(await pet.evaluate(element => element.getAnimations({ subtree: true }).length), 0);
  const requestPose = await image.evaluate(element => getComputedStyle(element).top);
  await pet.click();
  await detail.getByRole('note').getByText('승인 요청', { exact: true }).waitFor();
  await reaction('idle');
  assert.equal(await pet.evaluate(element => element.getAnimations({ subtree: true }).length), 0);
  assert.equal(await image.evaluate(element => getComputedStyle(element).top), requestPose,
    '알림을 읽은 뒤에도 마지막 승인 신호가 남아 있으면 승인 자세를 유지합니다.');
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

async function verifyThemeApplied({ page, widget }, scheme) {
  await Promise.all([page, widget].map(view => view.waitForFunction(expected =>
    matchMedia('(prefers-color-scheme: dark)').matches === (expected === 'dark') &&
    getComputedStyle(document.documentElement).colorScheme === expected, scheme)));
}

async function verifyThemeOptions(dashboard) {
  const { page, widget } = dashboard;
  const group = page.getByRole('radiogroup', { name: '화면 테마', exact: true });
  await group.getByRole('radio', { name: '시스템', checked: true }).waitFor();
  assert.deepEqual(await group.getByRole('radio').allInnerTexts(), ['라이트', '다크', '시스템']);
  assert.equal(await page.evaluate(() => window.amatta.readTheme()), 'system');
  const systemIsDark = rendererOnly ? false : await dashboard.nativeThemeIsDark();
  await verifyThemeApplied(dashboard, systemIsDark ? 'dark' : 'light');
  const backgrounds = () => Promise.all([page.locator('body'), widget.locator('button[data-widget-mode]')]
    .map(element => element.evaluate(e => getComputedStyle(e).backgroundColor)));
  await group.getByRole('radio', { name: '라이트' }).click();
  await verifyThemeApplied(dashboard, 'light');
  const light = await backgrounds();
  await group.getByRole('radio', { name: '다크' }).click();
  await verifyThemeApplied(dashboard, 'dark');
  const dark = await backgrounds();
  assert.ok(light.every((value, i) => value !== dark[i]), '두 창의 배경색이 선택한 테마를 따라야 합니다.');
  await group.getByRole('radio', { name: '시스템' }).click();
  await verifyThemeApplied(dashboard, systemIsDark ? 'dark' : 'light');
  if (rendererOnly) {
    await dashboard.setSystemScheme('dark');
    await verifyThemeApplied(dashboard, 'dark');
    await dashboard.setSystemScheme('light');
    await verifyThemeApplied(dashboard, 'light');
  }
  await group.getByRole('radio', { name: '라이트' }).click();
  await verifyThemeApplied(dashboard, 'light');
}

async function verifyFrameArtwork(image) {
  const uniqueFrames = await image.evaluate(image => {
    const canvas = document.createElement('canvas');
    const columns = image.parentElement.dataset.frames === 'fox' ? 4 : 6;
    const rows = columns === 4 ? 8 : 4;
    const size = image.naturalWidth / columns;
    if (image.naturalHeight !== rows * size) throw new Error('캐릭터 시트의 각 칸은 정사각형이어야 합니다.');
    canvas.width = canvas.height = 72;
    const pen = canvas.getContext('2d');
    return Array.from({ length: rows }, (_, row) => {
      const drawings = new Set();
      for (let column = 0; column < columns; column++) {
        pen.clearRect(0, 0, canvas.width, canvas.height);
        pen.drawImage(image, column * size, row * size, size, size, 0, 0, canvas.width, canvas.height);
        const pixels = pen.getImageData(0, 0, canvas.width, canvas.height).data;
        if (!pixels.some((value, i) => i % 4 === 3 && value > 0)) throw new Error('캐릭터 시트에 빈 프레임이 있습니다.');
        drawings.add(canvas.toDataURL());
      }
      return drawings.size;
    });
  });
  assert.ok(uniqueFrames.every(count => count >= 3), '각 반응에는 서로 다른 그림이 적어도 세 장 필요합니다.');
}

async function verifyWidgetDrag(dashboard, corner) {
  const { widget, page } = dashboard;
  const grab = corner === 'top-left' ? { x: 30, y: 20 } : { x: 76, y: 80 };
  // Playwright injects pointer events into Chromium. Supply the matching desktop
  // cursor separately so testing a screen edge never moves the user's mouse.
  const drag = rendererOnly ? null : await dashboard.prepareDrag(corner);
  dashboard.readDragPhases?.();
  try {
    await widget.mouse.move(grab.x, grab.y);
    await widget.mouse.down();
    await widget.mouse.move(grab.x + 15, grab.y + 12);
    await widget.mouse.up();
    await widget.evaluate(() => window.amattaWidget.readState());
    if (drag) {
      await waitForBridgeState(() => drag.evaluate(d => {
        const b = d.win.getBounds();
        return Math.abs(b.x - d.expected.x) <= 1 && Math.abs(b.y - d.expected.y) <= 1;
      }), moved => moved, '끌어 놓은 위젯이 디스플레이 작업 영역 경계에 맞아야 합니다.');
    } else {
      const phases = dashboard.readDragPhases();
      assert.deepEqual(phases[0], { phase: 'start', offset: grab });
      assert.ok(phases.some(item => item.phase === 'move'));
      assert.equal(phases.at(-1).phase, 'end');
    }
    assert.ok(await page.getByRole('heading', { name: '위젯 모양' }).isVisible(), '드래그 후에는 세션을 열지 않습니다.');
  } finally {
    if (drag) {
      await drag.evaluate(d => d.restore());
      await drag.dispose();
    }
  }
}

async function verifyWidgetAppearance(dashboard, directory, connection, approval, working, ended) {
  const { page, widget } = dashboard;
  const simple = page.getByRole('radio', { name: '심플형', exact: true });
  const character = page.getByRole('radio', { name: '캐릭터형', exact: true });
  const pet = widget.locator('button[data-widget-mode="character"]');
  const petImage = pet.locator('img');
  await page.getByRole('heading', { name: '위젯 모양' }).waitFor();
  assert.equal(await simple.isChecked(), true);
  await widget.emulateMedia({ reducedMotion: 'no-preference' });
  const simpleWorking = widget.locator('[data-widget-working]');
  assert.equal(await simpleWorking.textContent(), '작업중...');
  await verifyWorkingDots(simpleWorking);
  await verifyWidgetDrag(dashboard, 'top-left');
  await character.click();
  await verifyWidgetSize(dashboard, 152, 116);
  await pet.waitFor();
  await verifyWidgetDrag(dashboard, 'bottom-right');
  await widget.waitForFunction(() => {
    const image = document.querySelector('.widget-pet-image');
    return image?.complete && image.naturalWidth > 0;
  });
  const builtin = await petImage.getAttribute('src');
  await verifyFrameArtwork(petImage);
  // The sidebar test restores the OS preference. CI can have reduced motion enabled.
  await page.bringToFront();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const preview = page.getByRole('combobox', { name: '동작 미리보기' });
  const focusedPose = name => page.getByRole('option', { name, exact: true }).and(page.locator(':focus'));
  await preview.press('Enter');
  await focusedPose('대기').waitFor();
  assert.equal(await page.getByRole('option').count(), 8);
  await page.keyboard.press('ArrowDown');
  await focusedPose('작업 중').waitFor();
  await page.keyboard.press('Escape');
  await preview.and(page.locator(':focus')).waitFor();
  assert.equal(await preview.innerText(), '대기');
  await preview.press('Enter');
  await focusedPose('대기').waitFor();
  await page.keyboard.press('ArrowDown');
  await focusedPose('작업 중').waitFor();
  await page.keyboard.press('Enter');
  await verifyMotionCycle(page, 'working', 960);
  for (const [pose, name, duration] of [
    ['approval', '승인 요청', 2144], ['input', '입력 요청', 2144],
    ['stop', '응답 종료 신호', 2048], ['error', '연결 오류', 1920],
    ['sleepy', '졸기', 2560], ['sulking', '기다리기', 3360],
  ]) {
    await preview.click();
    await page.getByRole('option', { name, exact: true }).click();
    await verifyMotionCycle(page, pose, duration);
  }
  await preview.click();
  await page.getByRole('option', { name: '대기', exact: true }).click();
  assert.equal(await pet.getAttribute('data-reaction'), 'idle', '이전에 수신한 승인 요청을 모션으로 재생하지 않습니다.');
  assert.match(await pet.getAttribute('title'), /작업중 ·/u);
  await pet.locator('[data-pose="approval"]').waitFor();
  assert.equal(await pet.locator('[data-widget-badge="attention"]').innerText(), '1');
  assert.match(await pet.locator('[data-widget-speech="attention"]').innerText(), /승인 요청/u);
  assert.equal(await pet.locator('[data-widget-sparkles]').count(), 0);
  assert.ok(await widget.evaluate(() => [document.documentElement, document.body, document.getElementById('root')].every(
    element => getComputedStyle(element).backgroundColor === 'rgba(0, 0, 0, 0)')), '캐릭터 주변 바탕은 투명해야 합니다.');
  await screenshot(widget, 'widget-character');
  await captureCharacterBackdrops(widget);
  if (screenshotDir) {
    await page.getByRole('radio', { name: '다크', exact: true }).click();
    await verifyThemeApplied(dashboard, 'dark');
    await screenshot(page, 'settings-dark');
    await page.getByRole('radio', { name: '라이트', exact: true }).click();
    await verifyThemeApplied(dashboard, 'light');
  }
  await pet.press('Enter');
  await page.locator('#session-detail').getByText(approval.id, { exact: true }).waitFor();
  await page.getByRole('button', { name: '설정', exact: true }).click();
  await waitForBridgeState(() => page.evaluate(() => window.amatta.readState()),
    state => state.notificationFeed === 'connected', '알림 스트림이 연결되어야 합니다.');
  await verifyUnseenReactions(dashboard, connection, approval, working, ended);
  await page.getByRole('button', { name: '캐릭터 생성', exact: true }).click();
  await widget.waitForFunction(() => {
    const image = document.querySelector('.widget-pet-image');
    return image?.src.startsWith('data:image/png;base64,') && image.naturalWidth === 144 && image.naturalHeight === 96;
  });
  const generated = await petImage.getAttribute('src');
  await verifyFrameArtwork(petImage);
  await verifyMotionCycle(widget, 'idle', 3200);
  await simple.click();
  await widget.locator('button[data-widget-mode="simple"]').waitFor();
  await verifyWidgetSize(dashboard, 320, 48);
  await character.click();
  await pet.waitFor();
  await widget.waitForFunction(src => document.querySelector('.widget-pet-image')?.getAttribute('src') === src, generated);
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
  assert.equal(await petImage.evaluate(image => image.getAnimations().length), 0, '가져온 단일 이미지는 그대로 표시합니다.');
  await sendHook(connection, approval, 'PreToolUse', { turn_id: 'turn-a', tool_name: 'Bash', tool_use_id: 'call-after-import' });
  await pet.locator('[data-pose="working"][data-frames="still"]').waitFor();
  assert.match(await pet.getAttribute('aria-label'), /작업중 ·/u);
  assert.equal(await petImage.evaluate(image => image.getAnimations().length), 0);
  return petImage.getAttribute('src');
}

async function verifyCharacterPrompt(page, clipboardWrites) {
  const open = page.getByRole('button', { name: '이미지 생성 프롬프트', exact: true });
  await open.click();
  const description = page.getByRole('textbox', { name: '캐릭터 설명', exact: true });
  const preview = page.getByRole('textbox', { name: '생성 프롬프트', exact: true });
  const copy = page.getByRole('button', { name: '프롬프트 복사', exact: true });
  const copied = page.getByText('복사됨', { exact: true });
  assert.equal(await description.inputValue(), '');
  const defaultPrompt = await preview.inputValue();
  assert.match(defaultPrompt, /기준 이미지/u);
  assert.match(defaultPrompt, /투명/u);
  assert.match(defaultPrompt, /72/u);
  await copy.click();
  await copied.waitFor();

  const subject = '남색 표시등이 있는 흰색 구형 로봇';
  await description.fill(subject);
  await copied.waitFor({ state: 'hidden' });
  const customPrompt = await preview.inputValue();
  assert.ok(customPrompt.includes(subject));
  assert.notEqual(customPrompt, defaultPrompt);
  await copy.click();
  await copied.waitFor();
  const output = page.getByRole('combobox', { name: '생성할 이미지' });
  for (const name of ['대기', '작업 중', '승인 요청', '입력 요청', '응답 종료 신호', '연결 오류', '졸기', '기다리기']) {
    await output.click();
    await page.getByRole('option', { name, exact: true }).click();
    const motion = await preview.inputValue();
    assert.ok(motion.includes(subject) && motion.includes(name) && motion.includes('4열·세로 1행'));
    assert.equal(motion.match(/^[1-4]\. /gmu)?.length, 4);
    assert.doesNotMatch(motion, /여우|스카프/u);
  }
  const waitingPrompt = await preview.inputValue();
  assert.match(waitingPrompt, /스피너/u);
  await copy.click();
  await copied.waitFor();
  assert.deepEqual((await clipboardWrites()).slice(-3), [defaultPrompt, customPrompt, waitingPrompt]);
  await open.click();
}

async function launchElectron(connectionFile, profile, { atLogin = false } = {}) {
  const executablePath = packagedExe ?? (await import('electron')).default;
  const launchArgs = ['--user-data-dir=' + profile];
  if (!packagedExe) launchArgs.push('.');
  const cwd = packagedExe ? dirname(profile) : root;
  const env = { ...process.env, AMATTA_CONNECTION_FILE: connectionFile };
  delete env.ELECTRON_RUN_AS_NODE;
  const application = await _electron.launch({
    executablePath, cwd, args: atLogin ? [...launchArgs, '--amatta-login-start'] : launchArgs,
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
    // Let Electron's nativeTheme control the media query in the actual windows.
    // Playwright otherwise emulates light mode for pages it attaches to.
    await Promise.all([page, widget].map(view => view.emulateMedia({ colorScheme: null })));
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
      focusDashboard: () => application.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows().find(item => item.webContents.getURL().endsWith('/index.html'));
        win.focus();
        win.webContents.focus();
      }),
      dashboardVisible: () => application.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().find(item => item.webContents.getURL().endsWith('/index.html')).isVisible()),
      nativeThemeIsDark: () => application.evaluate(({ nativeTheme }) => nativeTheme.shouldUseDarkColors),
      widgetVisible: () => application.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().find(item => item.webContents.getURL().endsWith('?view=widget')).isVisible()),
      closeWidget: () => application.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows().find(item => item.webContents.getURL().endsWith('?view=widget')).close();
      }),
      primaryWorkArea: () => application.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea),
      widgetLimits: () => application.evaluate(({ BrowserWindow }) => {
        const top = BrowserWindow.getAllWindows().find(item => item.webContents.getURL().endsWith('?view=widget'));
        return [top.getMinimumSize(), top.getMaximumSize()];
      }),
      widgetBounds: () => application.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().find(item => item.webContents.getURL().endsWith('?view=widget')).getBounds()),
      prepareDrag: corner => application.evaluateHandle(({ BrowserWindow, screen }, corner) => {
        const win = BrowserWindow.getAllWindows().find(item => item.webContents.getURL().endsWith('?view=widget'));
        const bounds = win.getBounds();
        const area = screen.getDisplayMatching(bounds).workArea;
        const cursor = { x: area.x, y: area.y };
        const expected = { ...cursor };
        if (corner === 'bottom-right') {
          cursor.x += area.width - 1;
          cursor.y += area.height - 1;
          expected.x += area.width - bounds.width;
          expected.y += area.height - bounds.height;
        }
        const original = screen.getCursorScreenPoint;
        screen.getCursorScreenPoint = () => cursor;
        return { win, expected, restore: () => { screen.getCursorScreenPoint = original; } };
      }, corner),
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
    await page.getByRole('heading', { name: '수집기에 연결할 수 없어요' }).waitFor();
    const indicator = page.locator('.shell-connection .connection-indicator');
    const pulse = () => indicator.evaluate(dot => getComputedStyle(dot).animationName);
    assert.equal(await pulse(), 'none');
    await dashboard.widget.getByRole('button', { name: '수집기 연결 미확인 · 대시보드 열기' }).waitFor();
    if (!rendererOnly) await verifyWidgetOnPrimary(dashboard);
    await summaryIndicator(page, '세션 수 미확인').waitFor();
    await summaryIndicator(page, '확인할 세션 수 미확인').waitFor();
    await page.getByRole('button', { name: '다시 연결' }).click();
    stage = '수집기 복구 및 빈 화면';
    await unlink(connection);
    server = spawn(process.execPath, [join(root, 'src/main/collector.mjs'), connection, 'synthetic'],
      { cwd: root, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    server.stderr.setEncoding('utf8').on('data', chunk => process.stderr.write(chunk));
    server.on('error', error => console.error('수집기 실행 오류', error.message));
    await page.getByRole('heading', { name: '아직 연결된 세션이 없어요' }).waitFor();
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    assert.equal(await pulse(), 'collector-pulse');
    assert.equal(await indicator.evaluate(dot => getComputedStyle(dot).animationDuration), '2s');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await pulse(), 'none');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await summaryIndicator(page, '세션 0개').waitFor();
    await summaryIndicator(page, '확인 필요 0개').waitFor();
    await dashboard.widget.getByRole('button', { name: '세션 0개, 확인 필요 0개 · 대시보드 열기' }).waitFor();
    await page.getByText('합성 데이터', { exact: true }).waitFor();
    await verifyDocumentFont(page);
    await assertAligned(page, ['.context-title', '.shell-empty h1']);
    await assertAligned(page, ['#session-list-title', '.sidebar-notice']);
    await screenshot(page, 'empty');
    stage = '데스크톱 제목 표시줄과 메뉴·방문 기록';
    await verifyTitleBar(dashboard);

    stage = '빈 세션에서 프로젝트 연결 안내와 설치 명령 확인';
    await page.getByRole('button', { name: '프로젝트 연결 방법' }).click();
    const guide = page.getByRole('region', { name: '프로젝트 연결', exact: true });
    const setupProject = join(directory, '프로젝트 연결 확인');
    await mkdir(setupProject);
    for (const [tool, title, target] of [
      ['codex', 'Codex CLI 연결 방법', '.codex/hooks.json'],
      ['claude-code', 'Claude Code 연결 방법', '.claude/settings.local.json'],
    ]) {
      const toggle = guide.getByRole('button', { name: title, exact: true });
      if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
      const command = await guide.getByRole('region', { name: title, exact: true }).locator('pre code').innerText();
      const psLiteral = value => "'" + value.replace(/['\u2018-\u201b]/gu, "'$&") + "'";
      assert.equal(command, 'node ' + psLiteral(join(scriptsRoot, tool, 'manage-hooks.mjs')) + ' install '
        + psLiteral(target.replaceAll('/', '\\')) + ' ' + psLiteral(connection));
      await runFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command],
        { cwd: setupProject, windowsHide: true, timeout: 8000 });
      const config = JSON.parse(await readFile(join(setupProject, target), 'utf8'));
      assert.ok(config.hooks.SessionStart.length > 0, title + '의 프로젝트 설정이 생성되어야 합니다.');
    }
    await page.getByRole('button', { name: '뒤로 가기' }).click();
    await page.getByRole('heading', { name: '아직 연결된 세션이 없어요' }).waitFor();

    stage = '동일 경로 세션 구분, 정렬 및 필터';
    await sendHook(connection, approval, 'UserPromptSubmit', { turn_id: 'turn-a-initial' });
    await sendHook(connection, approval, 'PreToolUse', { turn_id: 'turn-a-initial', tool_name: 'Bash', tool_use_id: 'call-a' });
    await sendHook(connection, approval, 'PermissionRequest', { turn_id: 'turn-a-initial', tool_name: 'Bash' });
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
    await detail.getByText(approval.id, { exact: true }).waitFor();
    await row(working).click();
    await detail.getByText(working.id, { exact: true }).waitFor();
    await page.getByRole('button', { name: '뒤로 가기' }).click();
    await detail.getByText(approval.id, { exact: true }).waitFor();
    await row(ended).click();
    assert.ok(await page.getByRole('button', { name: '앞으로 가기' }).isDisabled());
    await row(approval).click();
    await verifySignalColor(detail.getByRole('note').getByText('승인 요청', { exact: true }), 'amber');
    await verifySessionBadge(row(approval), '승인 요청', '--attention-dot');
    await verifySessionBadge(row(working), '작업 중', '--working-dot');
    await verifySessionBadge(row(ended), '세션 종료', '--muted-foreground');
    await firstFont(detail.getByRole('heading', { name: 'Orchard', exact: true }));
    await firstFont(page.getByLabel('세션 필터').getByRole('radio', { name: '전체', exact: true }));
    if (rendererOnly) await verifyKoreanGlyphs(page);
    const contentEdges = ['.context-title', '#detail-title', '#requests-heading', '#activity-heading', '#session-detail > [data-slot="separator"]'];
    const sidebarEdges = ['.sidebar-navigation', '#session-list-title', '.shell-filters', '.session-row', '.sidebar-footer'];
    const sidebarLabels = ['.shell-navigation-item > span', '.sidebar-footer .shell-connection > span:nth-child(2)'];
    const rowLabels = ['.session-name-line strong', '.session-path', '.session-identity', '.session-event'];
    await assertAligned(page, contentEdges);
    await assertAligned(page, sidebarEdges);
    await assertAligned(page, sidebarLabels);
    await assertAligned(page, rowLabels);
    await screenshot(page, 'sessions');
    if (screenshotDir) await screenshot(page, 'session-badges', { clip: await page.locator('.sidebar-rows').boundingBox(), scale: 'css' });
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
    stage = '사이드바 접기 애니메이션·레일 탐색·본문 유지·동작 줄이기';
    await verifySidebar(page, working.id);
    await row(approval).click();
    await dashboard.resize(1280, 840);
    await page.waitForFunction(() => innerWidth > 1000);
    stage = '세션 요약의 접근 가능한 이름, 마우스 및 키보드 툴팁';
    await verifySummaryTooltips(page);
    const copyButton = detail.getByRole('button', { name: '경로 복사' });
    const copyTooltip = page.getByRole('tooltip', { name: '경로 복사' });
    await copyButton.focus();
    await copyTooltip.waitFor();
    await copyButton.press('Escape');
    await copyTooltip.waitFor({ state: 'hidden' });
    await detail.getByText('감지할 수 있는 항목', { exact: true }).click();
    await detail.getByText('승인 대기 여부', { exact: true }).waitFor();
    await detail.getByText('감지할 수 있는 항목', { exact: true }).click();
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
    await widget.getByRole('button', { name: /세션 2개.*확인 필요 1개.*세션 상세 열기/u }).waitFor();
    await screenshot(widget, 'widget');
    await widget.getByRole('button').click();
    await detail.getByText(approval.id, { exact: true }).waitFor();
    await row(working).waitFor();
    stage = '세션 상세와 경로 복사';
    await row(working).click();
    await detail.getByText(working.id, { exact: true }).waitFor();
    await detail.getByText('아직 받은 요청이 없어요.', { exact: true }).waitFor();
    assert.equal(await detail.getByText(orchardPath, { exact: true }).getAttribute('title'), orchardPath);
    const clipboardWrites = await dashboard.captureClipboard();
    await detail.getByRole('button', { name: '경로 복사' }).click();
    await detail.getByText('경로를 복사했어요.', { exact: true }).waitFor();
    assert.deepEqual(await clipboardWrites(), [orchardPath]);

    stage = '설정 변경 및 저장';
    await page.getByRole('button', { name: '설정', exact: true }).click();
    // Exercise the renderer bridge without changing Windows startup entries.
    if (rendererOnly) {
      const name = 'Windows 로그인 시 자동 시작';
      for (const previous of [false, true]) {
        await page.getByRole('switch', { name, checked: previous, disabled: false, exact: true }).click();
        await page.getByRole('switch', { name, checked: !previous, disabled: false, exact: true }).waitFor();
        assert.equal(await page.evaluate(() => window.amatta.readLoginStart()), !previous);
      }
    }
    await firstFont(page.locator('label[for="preference-paused"]'));
    await assertAligned(page, ['.context-title', '#settings-title', '#notifications-heading', '#collector-heading', 'label[for="preference-paused"]']);
    stage = '두 창의 라이트·다크·시스템 테마';
    await verifyThemeOptions(dashboard);
    stage = '위젯 외형 전환·파일 가져오기·캐릭터 생성 및 실시간 모션';
    const importedCharacter = await verifyWidgetAppearance(dashboard, directory, connection, approval, working, ended);
    stage = '기본·사용자 이미지 생성 프롬프트 미리보기와 복사';
    await verifyCharacterPrompt(page, await dashboard.captureClipboard());
    stage = '알림 설정 변경 및 저장';
    await sendHook(connection, approval, 'Stop', { turn_id: 'turn-a', stop_hook_active: false });
    await widget.locator('[data-reaction="stop"]').waitFor();
    const stopBubble = widget.locator('[data-widget-speech="stop"]');
    assert.match(await stopBubble.innerText(), /응답 종료 신호/u);
    const lightBubble = await stopBubble.evaluate(b => getComputedStyle(b).backgroundColor);
    await page.getByRole('radio', { name: '다크', exact: true }).click();
    await verifyThemeApplied(dashboard, 'dark');
    assert.notEqual(await stopBubble.evaluate(b => getComputedStyle(b).backgroundColor), lightBubble,
      '캐릭터 말풍선에도 선택한 테마가 표시되어야 합니다.');
    for (const [name, checked] of [['전체 알림 일시 정지', true], ['응답 종료 신호', false]]) {
      const control = page.getByRole('switch', { name, exact: true });
      assert.equal(await control.isChecked(), !checked);
      await control.focus();
      await control.press('Space');
      await page.getByRole('switch', { name, checked, disabled: false, exact: true }).waitFor({ state: 'attached' });
    }
    await summaryIndicator(page, '알림 일시 정지 중').waitFor();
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
    const savedBounds = rendererOnly ? null : await dashboard.widgetBounds();
    await dashboard.close();
    dashboard = null;
    dashboard = await launch(connection, profile);
    if (savedBounds) {
      await waitForBridgeState(dashboard.widgetVisible, visible => visible, '재실행한 위젯이 표시되어야 합니다.');
      await verifyWidgetSize(dashboard, 152, 116);
      assert.deepEqual(await dashboard.widgetBounds(), savedBounds, '다시 실행하면 위젯 위치를 복원합니다.');
    }
    page = dashboard.page;
    await row(working).click();
    await page.locator('#session-detail').getByRole('note').getByText('응답 종료 신호', { exact: true }).waitFor();
    assert.equal((await ids())[0], working.id);
    await page.getByLabel('세션 필터').getByRole('radio', { name: '작업 중', exact: true }).click();
    await page.getByRole('heading', { name: '필터에 맞는 세션이 없어요' }).waitFor();
    await page.getByRole('button', { name: '전체 보기', exact: true }).click();
    await row(working).waitFor();
    await page.getByRole('button', { name: '설정', exact: true }).click();
    await page.getByRole('radio', { name: '캐릭터형', checked: true, exact: true }).waitFor();
    await page.getByRole('radio', { name: '다크', checked: true, exact: true }).waitFor();
    await verifyThemeApplied(dashboard, 'dark');
    await dashboard.widget.waitForFunction(src =>
      document.querySelector('.widget-pet-image')?.getAttribute('src') === src &&
      document.querySelector('[data-widget-mode="character"]')?.dataset.reaction === 'idle', importedCharacter);
    await page.getByRole('switch', { name: '전체 알림 일시 정지', checked: true }).waitFor({ state: 'attached' });
    await summaryIndicator(page, '알림 일시 정지 중').waitFor();
    assert.equal(await page.getByRole('switch', { name: '응답 종료 신호', exact: true }).isChecked(), false);
    stage = '세션별 요약·상세 분리와 보관 한도 표시';
    await verifyRetainedDetail(page, connection, working);
    stage = '같은 ID를 가진 Codex·Claude Code 세션의 도구 필터와 상세';
    await verifyToolFilter(dashboard, connection, working);
    stage = '사이드바 마지막 수신 상대 시간과 정확한 시각';
    await verifySidebarTime(page, connection, working);
    if (!rendererOnly) {
      stage = '위젯을 닫은 뒤 재시작';
      await dashboard.closeWidget();
      await waitForBridgeState(dashboard.widgetVisible, visible => !visible, '닫은 위젯은 숨겨져야 합니다.');
      stage = '로그인 인수로 시작 시 숨긴 창·위젯, 수집기 및 수동 재실행';
      await dashboard.close();
      dashboard = null;
      const ownedConnection = join(directory, '앱 소유', 'connection.json');
      dashboard = await launchElectron(ownedConnection, profile, { atLogin: true });
      await waitForBridgeState(
        () => readFile(ownedConnection, 'utf8').then(JSON.parse).catch(() => null),
        value => value?.pid === dashboard.pid, '로그인 실행 시 앱 프로세스가 자체 수집기를 시작합니다.');
      await sendHook(ownedConnection, working, 'UserPromptSubmit', { turn_id: 'owned-turn' });
      assert.equal(await dashboard.widgetVisible(), false, '사용자가 숨긴 위젯을 로그인 때 열지 않습니다.');
      assert.equal(await dashboard.dashboardVisible(), false, '로그인 실행 시 대시보드를 숨깁니다.');
      await dashboard.reopenWindow();
      await dashboard.page.locator('#session-detail').getByText(working.id, { exact: true }).waitFor();
      stage = '설정에서 숨긴 위젯을 주 모니터로 복구';
      await dashboard.page.getByRole('button', { name: '설정', exact: true }).click();
      const showWidget = dashboard.page.getByRole('button', { name: '주 화면에 위젯 표시', exact: true });
      await showWidget.waitFor();
      assert.equal(await dashboard.widgetVisible(), false, '재실행하거나 설정을 열어도 사용자가 숨긴 위젯은 숨김 상태를 유지합니다.');
      await showWidget.click();
      await verifyWidgetOnPrimary(dashboard);
      await verifyWidgetSize(dashboard, 152, 116);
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
      await summaryIndicator(dashboard.page, '알림 설정 미확인').waitFor();
      await dashboard.page.getByRole('button', { name: '설정', exact: true }).click();
      await dashboard.page.getByText('설정을 불러오지 못했어요.', { exact: true }).waitFor();
      assert.equal(await dashboard.widgetVisible(), false);
      assert.equal(await readFile(settingsFile, 'utf8'), damaged);
      await writeFile(settingsFile, saved);
      await dashboard.page.getByRole('button', { name: '설정 다시 읽기' }).click();
      await dashboard.page.getByRole('switch', { name: '전체 알림 일시 정지', checked: true }).waitFor();
      assert.equal(await dashboard.widgetVisible(), false, '설정 재조회만으로 숨긴 위젯을 다시 표시하지 않습니다.');
      await dashboard.close();
      dashboard = null;
      dashboard = await launch(connection, profile);
      await verifyWidgetOnPrimary(dashboard);
    }
    console.log(label + ' 통과 · 연결 복구, 사이드바 애니메이션·레일 탐색·본문 유지, 위젯·세션 이동, 캐릭터 생성·가져오기·복원, 기본·미열람 반복 모션, 세션별 열람·동작 줄이기, 설정 저장 및 재실행, 단건 상세·보관 한도 표시');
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
