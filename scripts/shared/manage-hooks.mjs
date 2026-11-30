import { createHash, randomUUID } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { lstat, mkdir, open, rename, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

async function readManagedFile(path, { optional = false } = {}) {
  let entry;
  try { entry = await lstat(path, { bigint: true }); }
  catch (error) { if (optional && error.code === 'ENOENT') return null; throw error; }
  // Atomic replacement and byte backups cannot preserve a link relationship.
  if (!entry.isFile() || entry.nlink !== 1n) {
    throw new Error('일반 파일 하나에만 Hook 설정을 적용할 수 있습니다. 파일 또는 링크를 확인하세요: ' + path);
  }
  const handle = await open(path, 'r');
  try {
    const opened = await handle.stat({ bigint: true });
    if (opened.dev !== entry.dev || opened.ino !== entry.ino || opened.nlink !== 1n) {
      throw new Error('작업 중 파일이 변경됐습니다. 설정을 확인한 뒤 다시 실행하세요: ' + path);
    }
    return await handle.readFile();
  } finally { await handle.close(); }
}

function parseConfig(bytes) {
  if (bytes === null) return {};
  const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  if (!isObject(value) || (Object.hasOwn(value, 'hooks') && !isObject(value.hooks))) {
    throw new Error('설정 파일의 최상위 값과 hooks 항목은 객체여야 합니다.');
  }
  return value;
}

// Keep the original PowerShell marker so existing Codex installs stay manageable.
// In exec form the marker is a separate inert argument to the Node forwarder.
function marked(handler, event, id) {
  const hash = createHash('sha256').update(event).update('\0').update(handler.command);
  if (Array.isArray(handler.args)) {
    hash.update('\0').update(JSON.stringify(handler.args));
    if (handler.onFailure !== undefined) hash.update('\0').update(JSON.stringify(handler.onFailure));
    return { ...handler, args: [...handler.args, '--amatta-owner=' + id + '/' + hash.digest('hex')] };
  }
  return { ...handler, command: handler.command + ' # Amatta/' + id + '/' + hash.digest('hex') };
}

function ownership(handler, event, id) {
  const prefix = '--amatta-owner=' + id + '/';
  const original = { type: 'command', command: handler?.command, timeout: 2 };
  if (Array.isArray(handler?.args) && handler.args.some(arg => typeof arg === 'string' && arg.startsWith(prefix))) {
    if (typeof handler.command !== 'string') return 'edited';
    original.args = handler.args.slice(0, -1);
    if (handler.onFailure !== undefined) original.onFailure = handler.onFailure;
  } else {
    if (typeof handler?.command !== 'string') return null;
    const suffix = handler.command.lastIndexOf(' # Amatta/' + id + '/');
    if (suffix < 0) return null;
    original.command = handler.command.slice(0, suffix);
  }
  return isDeepStrictEqual(handler, marked(original, event, id)) ? 'owned' : 'edited';
}

function merge(config, baseline, desired, id, install) {
  const hooks = { ...config.hooks };
  let changed = false;
  let edited = 0;
  for (const [event, [{ hooks: [handler] }]] of Object.entries(desired.hooks)) {
    const groups = hooks[event] ?? [];
    if ((Object.hasOwn(hooks, event) && !Array.isArray(hooks[event])) ||
        !groups.every(group => isObject(group) && Array.isArray(group.hooks))) {
      throw new Error('기존 Hook 그룹을 읽을 수 없습니다: ' + event);
    }
    let present = false;
    const managed = marked(handler, event, id);
    const next = groups.flatMap(group => {
      const kept = [];
      for (const entry of group.hooks) {
        const owner = ownership(entry, event, id);
        if (owner === 'owned') {
          if (install) kept.push(managed);
          present = true;
        } else {
          kept.push(entry);
          // A hand-installed copy is effective already and stays user-owned.
          if (!group.matcher && isDeepStrictEqual(entry, handler)) present = true;
          if (owner === 'edited') {
            present = true;
            edited++;
          }
        }
      }
      if (kept.length === group.hooks.length && isDeepStrictEqual(kept, group.hooks)) return [group];
      if (!kept.length && Object.keys(group).length === 1) return [];
      return [{ ...group, hooks: kept }];
    });
    if (install && !present) next.push({ hooks: [managed] });
    if (isDeepStrictEqual(next, groups)) continue;
    changed = true;
    if (next.length || Object.hasOwn(baseline.hooks ?? {}, event)) hooks[event] = next;
    else if (groups.length) delete hooks[event];
  }
  if (!changed) return { next: config, edited };
  const next = { ...config, hooks };
  if (!Object.keys(hooks).length && !Object.hasOwn(baseline, 'hooks')) delete next.hooks;
  return { next, edited };
}

function serialize(value, previous) {
  const text = previous?.toString('utf8') ?? '';
  const indentation = text.match(/\n([ \t]+)"/u)?.[1] ?? 2;
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : '';
  return Buffer.from(bom + JSON.stringify(value, null, indentation).replaceAll('\n', newline) + newline);
}

async function requireDirectory(directory) {
  const entry = await lstat(directory);
  if (entry.isSymbolicLink() || !entry.isDirectory()) {
    throw new Error('실제 디렉터리가 필요합니다. 폴더 또는 링크를 확인하세요: ' + directory);
  }
}

async function backupPath(file, id, { create = false } = {}) {
  const directory = join(dirname(file), '.amatta-backups');
  if (create) {
    try { await mkdir(directory, { mode: 0o700 }); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  await requireDirectory(directory);
  const ignore = join(directory, '.gitignore');
  const contents = await readManagedFile(ignore, { optional: create });
  if (contents === null) {
    await writeFile(ignore, '*\n', { flag: 'wx', mode: 0o600 });
  } else if (!['*', '*\n', '*\r\n'].includes(contents.toString('utf8'))) {
    throw new Error('백업을 보호하려면 전용 폴더의 .gitignore에 * 한 줄이 필요합니다. 기존 파일을 확인하세요: ' + ignore);
  }
  return join(directory, basename(file) + '.amatta-' + id + '.bak');
}

async function replaceConfig(file, previous, next) {
  const temporary = file + '.' + randomUUID() + '.tmp';
  try {
    if (next !== null) await writeFile(temporary, next, { flag: 'wx', mode: 0o600 });
    if (!isDeepStrictEqual(await readManagedFile(file, { optional: true }), previous)) {
      throw new Error('작업 중 설정 파일이 변경됐습니다. 최신 설정을 확인한 뒤 다시 실행하세요.');
    }
    if (next === null) await unlink(file);
    else await rename(temporary, file);
  } finally {
    await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
}

async function manageLocked(file, install, desired) {
  const sidecar = file + '.amatta-install.json';
  const existing = await readManagedFile(file, { optional: true });
  const config = parseConfig(existing);
  const metadata = await readManagedFile(sidecar, { optional: true });
  if (!install && !metadata) return { changed: false };
  const info = metadata ? JSON.parse(metadata.toString('utf8'))
    : { version: 2, id: randomUUID(), hadFile: existing !== null };
  if (![1, 2].includes(info?.version) || typeof info.id !== 'string' || !uuid.test(info.id) || typeof info.hadFile !== 'boolean') {
    throw new Error('Amatta 설치 기록을 읽을 수 없습니다: ' + sidecar);
  }
  if (existing === null && metadata && info.hadFile) {
    // The user deleted their config after the previous installation.
    await replaceConfig(sidecar, metadata, null);
    return install ? manageLocked(file, true, desired) : { changed: false };
  }
  let baselineBytes = metadata ? null : existing;
  if (metadata && info.hadFile) {
    const original = info.version === 1 ? file + '.amatta-' + info.id + '.bak' : await backupPath(file, info.id);
    baselineBytes = await readManagedFile(original);
  }
  const baseline = parseConfig(baselineBytes);
  const { next, edited } = merge(config, baseline, desired, info.id, install);
  if (isDeepStrictEqual(config, next)) {
    if (!install && metadata) await replaceConfig(sidecar, metadata, null);
    return { changed: false, edited };
  }
  const backup = existing === null ? null : await backupPath(file, metadata ? randomUUID() : info.id, { create: true });
  if (backup) await writeFile(backup, existing, { flag: 'wx', mode: 0o600 });
  // Keep the recipe before editing the actual config, so a retry can finish
  // either side of an interrupted install with the same ownership marker.
  if (!metadata) await replaceConfig(sidecar, null, Buffer.from(JSON.stringify(info) + '\n'));
  const restored = !install && isDeepStrictEqual(next, baseline);
  await replaceConfig(file, existing, restored ? baselineBytes : serialize(next, existing));
  if (!install) await replaceConfig(sidecar, metadata, null);
  return { changed: true, backup, edited };
}

export async function manageHookFile(filename, createHookConfig, action, target, connection = process.env.AMATTA_CONNECTION_FILE) {
  if (!['install', 'uninstall'].includes(action) || !target || basename(target).toLowerCase() !== filename) {
    throw new Error('사용법: node manage-hooks.mjs install <' + filename + ' 경로> [연결 파일] | uninstall <' + filename + ' 경로>');
  }
  const file = resolve(target);
  if (!connection && action === 'install' && !process.env.LOCALAPPDATA) throw new Error('수집기 연결 파일 경로가 필요합니다.');
  const endpoint = connection || join(process.env.LOCALAPPDATA || '.', 'Amatta', 'connection.json');
  if (action === 'install') await mkdir(dirname(file), { recursive: true });
  const lock = file + '.amatta.lock';
  let handle;
  try {
    await requireDirectory(dirname(file));
    handle = await open(lock, 'wx', 0o600);
  }
  catch (error) {
    if (error.code === 'ENOENT' && action === 'uninstall') return { changed: false };
    if (error.code !== 'EEXIST') throw error;
    throw new Error('다른 Amatta 설정 작업이 진행 중입니다. 종료된 작업의 잠금 파일은 확인 후 제거하세요: ' + lock);
  }
  try { return await manageLocked(file, action === 'install', createHookConfig(endpoint)); }
  finally { await handle.close(); await unlink(lock); }
}

export async function runHookManager(meta, manageHooks, toolName) {
  const script = process.argv[1];
  if (!(meta.main ?? (script && script !== '-' && pathToFileURL(realpathSync(script)).href === meta.url))) return;
  try {
    const [action, file, connection, ...extra] = process.argv.slice(2);
    if (extra.length || (action === 'uninstall' && connection)) throw new Error('예상하지 않은 인자입니다.');
    const result = await manageHooks(action, file, connection);
    console.log(result.changed ? (action === 'install' ? 'Amatta Hook을 설치했습니다.' : 'Amatta 관리 항목을 제거했습니다.') : '변경할 항목이 없습니다.');
    if (result.edited) console.log('직접 수정한 Hook ' + result.edited + '개를 보존했습니다. ' + toolName + ' /hooks에서 남은 명령을 확인하세요.');
    if (result.backup) console.log('변경 전 백업 ' + result.backup);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
