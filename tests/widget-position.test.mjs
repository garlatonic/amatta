import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createSettingsStore } from '../src/main/desktop-settings.mjs';
import { dragWidgetBounds, restoreWidgetBounds, widgetPositionForBounds } from '../src/main/widget-position.mjs';

const primary = { id: 1, workArea: { x: 0, y: 0, width: 1280, height: 800 } };
const left = { id: 2, workArea: { x: -1000, y: -100, width: 1000, height: 600 } };
const screen = {
  getPrimaryDisplay: () => primary,
  getAllDisplays: () => [primary, left],
  getDisplayNearestPoint: point => point.x < 0 ? left : primary,
  getDisplayMatching: bounds => bounds.x < 0 ? left : primary,
};

test('잡은 위치를 유지하며 두 모니터 사이로 이동하고 창 전체를 작업 영역 안에 둔다', () => {
  const offset = { x: 20, y: 13 };
  assert.deepEqual(dragWidgetBounds(screen, 'character', { x: 100, y: 413 }, offset),
    { x: 80, y: 400, width: 152, height: 116 });
  const bounds = dragWidgetBounds(screen, 'character', { x: -5, y: 499 }, offset);
  assert.deepEqual(bounds, { x: -152, y: 384, width: 152, height: 116 });
  assert.deepEqual(widgetPositionForBounds(screen, bounds), { displayId: 2, x: 848, y: 484 });
  assert.deepEqual(dragWidgetBounds(screen, 'simple', { x: -999, y: -100 }, offset),
    { x: -1000, y: -100, width: 320, height: 48 });
});

test('모양·작업 영역·모니터가 바뀌어도 저장한 위치에서 위젯 전체가 보인다', () => {
  const position = { displayId: 2, x: 848, y: 484 };
  assert.deepEqual(restoreWidgetBounds(screen, 'simple', position), { x: -320, y: 384, width: 320, height: 48 });
  const shifted = { id: 2, workArea: { x: 1280, y: 20, width: 800, height: 500 } };
  assert.deepEqual(restoreWidgetBounds({ ...screen, getAllDisplays: () => [primary, shifted] }, 'character', position),
    { x: 1928, y: 404, width: 152, height: 116 });
  assert.deepEqual(restoreWidgetBounds({ ...screen, getAllDisplays: () => [primary] }, 'character', position),
    { x: 848, y: 484, width: 152, height: 116 });
  assert.deepEqual(restoreWidgetBounds(screen, 'simple', null), { x: 480, y: 8, width: 320, height: 48 });
});

test('위치와 다른 설정의 동시 저장을 보존하고 재실행·이전 설정·잘못된 좌표를 처리한다', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'amatta-widget-position-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, 'settings.json');
  const store = createSettingsStore(file);
  assert.equal(await store.readWidgetPosition(), null);
  const position = { displayId: 2, x: 56, y: 40 };
  await Promise.all([store.writeWidgetPosition(position), store.writeWidgetVisible(false), store.update({ paused: true })]);
  const restarted = createSettingsStore(file);
  assert.deepEqual(await restarted.readWidgetPosition(), position);
  assert.equal(await restarted.readWidgetVisible(), false);
  assert.equal((await restarted.read()).paused, true);
  for (const invalid of [null, { ...position, displayId: '2' }, { ...position, x: -1 }, { ...position, y: 2.4 }]) {
    await assert.rejects(store.writeWidgetPosition(invalid));
  }
  assert.deepEqual(await store.readWidgetPosition(), position);
  await Promise.all([restarted.showWidgetOnPrimary(), restarted.writeTheme('dark')]);
  const restored = createSettingsStore(file);
  assert.equal(await restored.readWidgetVisible(), true);
  assert.equal(await restored.readWidgetPosition(), null);
  assert.equal(await restored.readTheme(), 'dark');
  assert.equal((await restored.read()).paused, true);
  await writeFile(file, JSON.stringify({ widgetPosition: { ...position, x: '56' }, paused: true }));
  assert.equal(await restarted.readWidgetPosition(), null);
  assert.equal((await restarted.read()).paused, true);
});
