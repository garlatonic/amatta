import { randomUUID } from 'node:crypto';
import { mkdir, open, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { crc32 } from 'node:zlib';
import { readSmallJson } from './desktop-state.mjs';
import { validWidgetPosition } from './widget-position.mjs';

const defaults = Object.freeze({ paused: false, stop: true, approval: true, input: true, details: false });
const storedDefaults = Object.freeze({ ...defaults, widgetVisible: true });
const maxSettingsBytes = 4096; // Keep the saved file readable by readSmallJson.
const appearanceDefaults = Object.freeze({ mode: 'simple', image: null });
const pngPrefix = 'data:image/png;base64,';
const maxPngBytes = 96 * 1024;
const maxAppearanceBytes = Math.ceil(maxPngBytes / 3) * 4 + 256;

function validMode(mode) {
  return mode === 'simple' || mode === 'character';
}

function validTheme(theme) {
  return theme === 'system' || theme === 'light' || theme === 'dark';
}

function validImage(image) {
  if (image === null) return true;
  if (typeof image !== 'string' || image.length > maxAppearanceBytes || !image.startsWith(pngPrefix)) return false;
  const encoded = image.slice(pngPrefix.length);
  const png = Buffer.from(encoded, 'base64');
  if (png.length < 45 || png.length > maxPngBytes || png.toString('base64') !== encoded ||
      png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') return false;

  let hasPixels = false;
  for (let offset = 8; offset + 12 <= png.length;) {
    const size = png.readUInt32BE(offset);
    const type = png.toString('latin1', offset + 4, offset + 8);
    const end = offset + 12 + size;
    if (end > png.length || crc32(png.subarray(offset + 4, end - 4)) !== png.readUInt32BE(end - 4)) return false;
    if (offset === 8) {
      if (type !== 'IHDR' || size !== 13) return false;
      const width = png.readUInt32BE(offset + 8);
      const height = png.readUInt32BE(offset + 12);
      if (width < 1 || height < 1 || width > 128 || height > 128) return false;
    } else if (type === 'IHDR' || type === 'acTL' || type === 'fcTL' || type === 'fdAT') {
      return false;
    }
    if (type === 'IDAT' && size > 0) hasPixels = true;
    if (type === 'IEND') return hasPixels && size === 0 && end === png.length;
    offset = end;
  }
  return false;
}

async function writeJson(file, value, maxBytes) {
  const json = JSON.stringify(value) + '\n';
  if (Buffer.byteLength(json) > maxBytes) throw new Error('설정 파일의 크기 제한을 초과합니다.');
  const temporaryFile = file + '.' + randomUUID() + '.tmp';
  try {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(temporaryFile, json, { flag: 'wx', mode: 0o600 });
    await rename(temporaryFile, file);
  } catch {
    await unlink(temporaryFile).catch(() => {});
    throw new Error('설정을 저장할 수 없습니다.');
  }
}

function notificationPreferences(value) {
  return Object.fromEntries(Object.keys(defaults).map(key => [key, value[key]]));
}

export function createSettingsStore(file) {
  let pending = Promise.resolve();
  const appearanceFile = join(dirname(file), 'widget-appearance.json');

  async function load() {
    let value;
    try {
      value = await readSmallJson(file);
    } catch (error) {
      if (error.code === 'ENOENT') return { ...storedDefaults };
      throw new Error('설정을 읽을 수 없습니다.');
    }
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
        Object.keys(storedDefaults).some(key => Object.hasOwn(value, key) && typeof value[key] !== 'boolean')) {
      throw new Error('설정을 읽을 수 없습니다.');
    }
    // Older versions can omit newer keys. Keep unrelated fields when updating this file.
    return { ...storedDefaults, ...value };
  }

  async function loadAppearance() {
    let handle;
    try {
      handle = await open(appearanceFile, 'r');
      if ((await handle.stat()).size > maxAppearanceBytes) return { ...appearanceDefaults };
      const value = JSON.parse((await handle.readFile('utf8')).replace(/^\uFEFF/u, ''));
      return {
        mode: validMode(value?.mode) ? value.mode : appearanceDefaults.mode,
        image: validImage(value?.image) ? value.image : null,
      };
    } catch (error) {
      if (error.code === 'ENOENT' || error instanceof SyntaxError) return { ...appearanceDefaults };
      throw new Error('위젯 모양을 읽을 수 없습니다.');
    } finally {
      await handle?.close();
    }
  }
  function enqueue(action) {
    const operation = pending.then(action);
    // Preserve IPC invocation order, including after a rejected write.
    pending = operation.catch(() => {});
    return operation;
  }
  function save(changes) {
    return enqueue(async () => {
      const next = { ...await load(), ...changes };
      await writeJson(file, next, maxSettingsBytes);
      return next;
    });
  }
  async function read() {
    await pending;
    return notificationPreferences(await load());
  }
  async function write(changes) {
    if (!changes || typeof changes !== 'object' || Array.isArray(changes) || !Object.keys(changes).length ||
        !Object.entries(changes).every(([key, value]) => Object.hasOwn(defaults, key) && typeof value === 'boolean')) {
      throw new Error('알림 설정 값이 올바르지 않습니다.');
    }
    return notificationPreferences(await save({ ...changes }));
  }
  async function readWidgetVisible() {
    await pending;
    return (await load()).widgetVisible;
  }
  async function writeWidgetVisible(visible) {
    if (typeof visible !== 'boolean') throw new Error('위젯 표시 설정 값이 올바르지 않습니다.');
    return (await save({ widgetVisible: visible })).widgetVisible;
  }
  async function showWidgetOnPrimary() {
    await save({ widgetVisible: true, widgetPosition: null });
  }
  async function readTheme() {
    await pending;
    const { theme } = await load();
    return validTheme(theme) ? theme : 'system';
  }
  async function writeTheme(theme) {
    if (!validTheme(theme)) throw new Error('테마 설정 값이 올바르지 않습니다.');
    return (await save({ theme })).theme;
  }
  async function readWidgetPosition() {
    await pending;
    const position = (await load()).widgetPosition;
    if (!validWidgetPosition(position)) return null;
    const { displayId, x, y } = position;
    return { displayId, x, y };
  }
  async function writeWidgetPosition(position) {
    if (!validWidgetPosition(position)) throw new Error('위젯 위치가 올바르지 않습니다.');
    const { displayId, x, y } = position;
    return (await save({ widgetPosition: { displayId, x, y } })).widgetPosition;
  }
  async function readWidgetAppearance() {
    await pending;
    return loadAppearance();
  }
  async function writeWidgetAppearance(changes) {
    if (!changes || typeof changes !== 'object' || Array.isArray(changes) || !Object.keys(changes).length ||
        !Object.entries(changes).every(([key, value]) =>
          (key === 'mode' && validMode(value)) || (key === 'image' && validImage(value)))) {
      throw new Error('위젯 모양 또는 캐릭터 이미지가 올바르지 않습니다.');
    }
    const patch = { ...changes };
    return enqueue(async () => {
      const next = { ...await loadAppearance(), ...patch };
      await writeJson(appearanceFile, next, maxAppearanceBytes);
      return next;
    });
  }
  return {
    read, write, update: write, readWidgetVisible, writeWidgetVisible, showWidgetOnPrimary, readWidgetPosition, writeWidgetPosition,
    readWidgetAppearance, writeWidgetAppearance, readTheme, writeTheme,
  };
}
