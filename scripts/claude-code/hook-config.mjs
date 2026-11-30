import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hookEvents } from '../../src/adapters/claude-code/hook.mjs';

export function createHookConfig(connectionFile) {
  const forwarder = fileURLToPath(new URL('./forward-hook.mjs', import.meta.url));
  // Claude Code's exec form runs node.exe with literal arguments on Windows.
  const handler = {
    type: 'command', command: process.execPath, args: [forwarder, resolve(connectionFile)], timeout: 2,
    onFailure: 'continue',
  };
  return { hooks: Object.fromEntries(hookEvents.map(event => [event, [{ hooks: [handler] }]])) };
}
