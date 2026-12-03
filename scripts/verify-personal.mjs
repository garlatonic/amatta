import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { chromium } from 'playwright-core';
import { startCollector } from '../src/main/collector.mjs';
import { startPersonal } from './personal.mjs';

const temp = await mkdtemp(join(tmpdir(), 'amatta-personal-test-'));
const connection = join(temp, 'test.json');
const run = promisify(execFile);
async function hook(id, name) {
  const command = run(process.execPath, ['scripts/codex/forward-hook.mjs', connection], { windowsHide: true });
  command.child.stdin.end(JSON.stringify({ session_id: id, turn_id: 't1', cwd: join(temp, id), hook_event_name: name }));
  const { stdout, stderr } = await command;
  assert.equal(stdout + stderr, '');
}

let collector, host, browser;
try {
  collector = await startCollector(connection, { evidence: 'synthetic' });
  host = await startPersonal(connection, 0);
  const url = new URL(host.url);
  const api = url.origin + '/api/state';
  const headers = { Authorization: 'Bearer ' + url.hash.slice(1) };
  assert.equal((await fetch(api)).status, 401);
  assert.equal((await fetch(api, { headers: { ...headers, Origin: 'https://example.com' } })).status, 403);
  assert.equal((await fetch(api, { headers, method: 'POST' })).status, 405);
  const first = await (await fetch(api, { headers })).json();
  assert.equal(first.state.connection, 'connected');
  assert.equal(first.state.evidence, 'synthetic');

  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage();
  // Exercise the browser's click callback without posting test banners to Windows.
  await page.addInitScript(() => {
    localStorage.setItem('amatta.notify', 'on');
    window.testNotifications = [];
    window.Notification = class {
      static permission = 'granted';
      constructor(title, { body }) {
        this.title = title;
        this.body = body;
        window.testNotifications.push(this);
      }
      close() {}
    };
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(host.url);
  await page.getByText('아직 연결된 세션이 없어요').waitFor();
  assert.equal(page.url(), url.origin + '/');
  await page.reload();
  await page.locator('[data-pose="idle"] img').waitFor();
  await page.getByText('수집기 연결됨').waitFor();
  await hook('project-a', 'UserPromptSubmit');
  await hook('project-b', 'UserPromptSubmit');
  await page.locator('[data-pose="working"]').waitFor();
  await page.getByRole('button', { name: /project-b/ }).click();
  await page.getByRole('heading', { name: 'project-b', exact: true }).waitFor();
  await hook('project-a', 'Stop');
  await page.locator('[data-pose="stop"]').waitFor();
  await page.locator('.widget-parallel-work').getByText('작업 중 1개').waitFor();
  const rowA = page.getByRole('button', { name: /project-a/ });
  const dot = rowA.getByRole('img', { name: '읽지 않은 알림' });
  await dot.waitFor();
  await page.waitForFunction(() => window.testNotifications.length === 1);
  assert.equal(await page.evaluate(() => window.testNotifications[0].body), '응답 종료 신호가 왔어요.');
  await page.evaluate(() => window.testNotifications[0].onclick());
  await page.getByRole('heading', { name: 'project-a', exact: true }).waitFor();
  await dot.waitFor({ state: 'detached' });
  await rowA.getByText('응답 종료 신호', { exact: true }).waitFor();
  const next = await (await fetch(api + '?after=' + first.cursor, { headers })).json();
  const stop = next.notices.find(notice => notice.type === 'stop' && notice.identity.nativeSessionId === 'project-a');
  assert.equal(stop?.title, 'Amatta · 합성');
  assert.equal(stop.body, '응답 종료 신호가 왔어요.');
  assert.deepEqual((await (await fetch(api, { headers })).json()).notices, []);
  // The old banner can still be clicked after its collector and session are gone.
  await collector.close();
  collector = await startCollector(connection, { evidence: 'synthetic' });
  await hook('project-b', 'UserPromptSubmit');
  const rowB = page.getByRole('button', { name: /project-b/ });
  await rowA.waitFor({ state: 'detached' });
  await rowB.click();
  await page.getByRole('heading', { name: 'project-b', exact: true }).waitFor();
  await page.evaluate(() => window.testNotifications[0].onclick());
  await page.getByRole('heading', { name: '선택한 세션을 찾을 수 없어요' }).waitFor();
  assert.equal(await rowB.getAttribute('aria-pressed'), 'false');
  await hook('project-b', 'PermissionRequest');
  const unreadB = rowB.getByRole('img', { name: '읽지 않은 알림' });
  await unreadB.waitFor();
  await page.getByRole('button', { name: '전체 보기' }).click();
  await page.getByRole('heading', { name: 'project-b', exact: true }).waitFor();
  await unreadB.waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
  console.log('Edge 개인 대시보드 · 인증, 두 합성 세션, 알림 클릭과 읽음, 수집기 재시작 후 만료된 알림 검증 통과');
} finally {
  await browser?.close();
  await host?.close();
  await collector?.close();
  await rm(temp, { recursive: true, force: true });
}
