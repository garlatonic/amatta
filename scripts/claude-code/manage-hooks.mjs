import { manageHookFile, runHookManager } from '../shared/manage-hooks.mjs';
import { createHookConfig } from './hook-config.mjs';

export function manageHooks(action, target, connection) {
  return manageHookFile('settings.local.json', createHookConfig, action, target, connection);
}

await runHookManager(import.meta, manageHooks, 'Claude Code');
