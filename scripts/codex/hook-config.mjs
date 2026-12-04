import { realpathSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { hookEvents } from '../../src/adapters/codex/hook.mjs';

function powershellLiteral(path) {
  // PowerShell also treats typographic single quotation marks as delimiters.
  return "'" + path.replace(/['\u2018-\u201b]/gu, match => "'" + match) + "'";
}

export function createHookConfig(connectionFile) {
  const forwarder = fileURLToPath(new URL('./forward-hook.mjs', import.meta.url));
  const command = '& ' + [process.execPath, forwarder, resolve(connectionFile)]
    .map(powershellLiteral).join(' ');
  const hooks = Object.fromEntries(hookEvents.map(event => [
    event, [{ hooks: [{ type: 'command', command, timeout: 2 }] }],
  ]));
  return { hooks };
}

async function generate() {
  const [connectionFile, outputFile, ...extra] = process.argv.slice(2);
  if (!connectionFile || extra.length) {
    throw new Error('사용법: node scripts/codex/hook-config.mjs <연결 파일> [새 hooks.json 경로]');
  }
  const config = JSON.stringify(createHookConfig(connectionFile), null, 2) + '\n';
  if (outputFile) {
    // Write UTF-8 directly. Windows PowerShell 5.1 uses UTF-16 for > redirection.
    await writeFile(outputFile, config, { encoding: 'utf8', flag: 'wx' });
  } else {
    process.stdout.write(config);
  }
}

if (import.meta.main ?? (process.argv[1] && pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url)) {
  try {
    await generate();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
