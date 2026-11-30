import { mkdir, open, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';
import { startCollector } from './collector.mjs';
import { readSmallJson } from './desktop-state.mjs';

function ownerExited(connection) {
  if (!Number.isSafeInteger(connection?.pid) || connection.pid <= 0 ||
      !Number.isInteger(connection.port) || connection.port < 1 || connection.port > 65535 ||
      typeof connection.token !== 'string' || !/^[0-9a-f]{64}$/u.test(connection.token)) return false;
  try {
    process.kill(connection.pid, 0);
    return false;
  } catch (error) {
    return error.code === 'ESRCH';
  }
}

async function releaseAbandonedConnection(file) {
  let previous;
  try { previous = await readSmallJson(file); }
  catch (error) { return error.code === 'ENOENT'; }
  if (!ownerExited(previous)) return false;
  // Two desktop profiles can share a collector. Serialize recovery of this owner's file.
  const claimPath = file + '.recover-' + previous.pid;
  let claim;
  try { claim = await open(claimPath, 'wx', 0o600); }
  catch (error) {
    if (error.code === 'EEXIST') return false;
    throw error;
  }
  try {
    const current = await readSmallJson(file);
    if (current.pid !== previous.pid || current.token !== previous.token) return false;
    await unlink(file);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return true;
    throw error;
  } finally {
    await claim.close();
    await unlink(claimPath);
  }
}

export function createDesktopCollector(connectionFile) {
  let starting;
  async function acquire() {
    await mkdir(dirname(connectionFile), { recursive: true });
    try {
      return await startCollector(connectionFile);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (!await releaseAbandonedConnection(connectionFile)) return null;
    }
    try { return await startCollector(connectionFile); }
    catch (error) {
      // An independent collector may have won the exclusive file creation.
      if (error.code === 'EEXIST') return null;
      throw error;
    }
  }
  return {
    async start() {
      starting ??= acquire().catch(error => { starting = undefined; throw error; });
      return await starting ? 'owned' : 'external';
    },
    async stop() {
      const owned = await starting;
      await owned?.close();
      starting = undefined;
    },
  };
}
