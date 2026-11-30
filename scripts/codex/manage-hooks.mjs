import { manageHookFile, runHookManager } from '../shared/manage-hooks.mjs';
import { createHookConfig } from './hook-config.mjs';

export function manageHooks(action, target, connection) {
  return manageHookFile('hooks.json', createHookConfig, action, target, connection);
}

await runHookManager(import.meta, manageHooks, 'Codex');
