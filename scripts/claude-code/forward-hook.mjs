import { selectHookFields } from '../../src/adapters/claude-code/hook.mjs';
import { runHookForwarder } from '../shared/forward-hook.mjs';

await runHookForwarder('claude-code', selectHookFields);
