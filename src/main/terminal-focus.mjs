import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { isSessionIdentity, sameSession } from '../domain/observation.mjs';

const run = promisify(execFile);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

export async function focusSessionTerminal(state, identity, runId, activate) {
  if (!isSessionIdentity(identity) || identity.toolId !== 'codex' || identity.sessionNamespace !== 'hook' ||
      !uuid.test(identity.nativeSessionId) || state.connection !== 'connected' || state.evidence !== 'live' ||
      state.runId !== runId) return 'unavailable';
  const session = state.sessions.find(item => sameSession(item, identity));
  if (!session || session.execution === 'ended') return 'unavailable';

  // Codex 0.172.0 shortens the title field to 29 characters plus three dots.
  const prefix = identity.nativeSessionId.slice(0, 29).toLowerCase();
  const uniquePrefix = !state.sessions.some(item => item.toolId === 'codex' && !sameSession(item, identity) &&
    item.nativeSessionId.toLowerCase().startsWith(prefix));
  return activate(identity.nativeSessionId, uniquePrefix);
}

export async function activateWindowsTerminal(script, id, uniquePrefix) {
  if (process.platform !== 'win32' || !uuid.test(id)) return 'unavailable';
  const shell = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  try {
    const { stdout } = await run(shell, ['-NoProfile', '-NonInteractive', '-File', script, id,
      uniquePrefix ? 'allow-short' : 'full'], { windowsHide: true, timeout: 6000, maxBuffer: 1024 });
    const result = stdout.trim();
    return ['focused', 'ambiguous', 'not-found', 'blocked'].includes(result) ? result : 'unavailable';
  } catch {
    return 'unavailable';
  }
}
