import { selectHookFields } from '../../src/adapters/codex/hook.mjs';
import { runHookForwarder } from '../shared/forward-hook.mjs';

await runHookForwarder('codex', selectHookFields);
