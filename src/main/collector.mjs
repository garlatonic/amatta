import { createHmac, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { closeSync, fstatSync, lstatSync, openSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createInterface } from 'node:readline';
import { adaptHook, codexHookCapabilities } from '../adapters/codex/hook.mjs';
import { createSessionStore } from '../domain/session-store.mjs';

const maxBodyBytes = 128 * 1024;
const deliveryIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

function isForwardedAt(value) {
  if (typeof value !== 'string' || value.length !== 24) return false;
  const millis = Date.parse(value);
  return Number.isFinite(millis) && new Date(millis).toISOString() === value;
}

// Human-readable summary for the headless collector, based on domain state.
function withStatusText(session) {
  let statusText = '현재 상태 미확인';
  if (session.waiting === 'confirmed') {
    statusText = session.attention === 'approval' ? '승인 대기' : '입력 대기';
  } else if (session.attention === 'approval') {
    statusText = '승인 요청 발생 · 현재 대기 여부와 해소 여부 미확인';
  } else if (session.attention === 'review') {
    statusText = '응답 종료 신호 · 현재 진행 여부 미확인';
  } else if (session.execution === 'working') {
    statusText = '작업 활동 관측';
  } else if (session.execution === 'ended') {
    statusText = '세션 종료 관측';
  } else if (session.execution === 'interrupted') {
    statusText = '중단 관측';
  }
  return { ...session, statusText };
}

async function collect(request, response, { token, evidence, projectReference, store }) {
  // Close each short-lived connection, including rejected or oversized requests.
  response.setHeader('Connection', 'close');
  const finish = (status) => response.writeHead(status).end();
  const readState = request.method === 'GET' && request.url === '/state';
  if (!readState && (request.method !== 'POST' || request.url !== '/events')) return finish(404);
  if (request.headers.authorization !== `Bearer ${token}`) return finish(401);
  if (readState) {
    response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    const sessions = store.snapshot().map(withStatusText);
    response.end(JSON.stringify({ evidence, capabilities: [codexHookCapabilities], sessions }));
    return;
  }
  if (request.headers['content-type']?.split(';')[0].trim() !== 'application/json') return finish(415);
  if (Number(request.headers['content-length']) > maxBodyBytes) return finish(413);

  let bytes = 0;
  const chunks = [];
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > maxBodyBytes) return finish(413);
    chunks.push(chunk);
  }
  let envelope;
  try {
    const json = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
    envelope = JSON.parse(json);
  } catch {
    return finish(400);
  }
  if (envelope?.toolId !== 'codex' || envelope.channel !== 'hook') return finish(422);
  if ('deliveryId' in envelope &&
      (typeof envelope.deliveryId !== 'string' || !deliveryIdPattern.test(envelope.deliveryId))) return finish(422);
  if ('forwardedAt' in envelope && !isForwardedAt(envelope.forwardedAt)) return finish(422);
  const observation = adaptHook(envelope.payload, projectReference);
  if (!observation) return finish(422);

  const record = { evidence, receivedAt: new Date().toISOString(), ...observation };
  if (envelope.deliveryId) record.deliveryId = envelope.deliveryId;
  if (envelope.forwardedAt) record.forwardedAt = envelope.forwardedAt;
  const { disposition, session } = store.apply(record);
  const state = { disposition, session: withStatusText(session) };
  process.stdout.write(JSON.stringify({ ...record, state }) + '\n', (error) => finish(error ? 500 : 204));
}

async function run(connectionFile, evidence) {
  if (process.argv.length !== 4 || !['synthetic', 'live'].includes(evidence)) {
    console.error('Usage: node src/main/collector.mjs <connection-file> <synthetic|live>');
    process.exitCode = 1;
    return;
  }
  const token = randomBytes(32).toString('hex');
  const projectKey = randomBytes(32);
  const projectReference = (cwd) => createHmac('sha256', projectKey).update(cwd).digest('hex').slice(0, 24);
  const context = { token, evidence, projectReference, store: createSessionStore() };
  const server = createServer({
    headersTimeout: 3000, requestTimeout: 3000, connectionsCheckingInterval: 1000,
  }, (req, res) => {
    collect(req, res, context).catch(() => res.destroy());
  });
  server.setTimeout(3000);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const connection = JSON.stringify({ port: server.address().port, token });
  try {
    const fd = openSync(connectionFile, 'wx', 0o600);
    try {
      const created = fstatSync(fd, { bigint: true });
      process.on('exit', () => {
        try {
          const current = lstatSync(connectionFile, { bigint: true });
          if (current.dev === created.dev && current.ino === created.ino) unlinkSync(connectionFile);
        } catch {
          // The operator may have already removed the connection file.
        }
      });
      writeFileSync(fd, connection);
    } finally {
      closeSync(fd);
    }
  } catch (error) {
    server.close();
    throw error;
  }
  process.once('SIGINT', () => server.close());
  process.once('SIGTERM', () => server.close());
  if (process.stdin.isTTY) {
    const terminal = createInterface({ input: process.stdin, terminal: false });
    terminal.on('line', (line) => {
      if (line.trim() === 'q') server.close();
    });
    server.once('close', () => terminal.close());
    console.error('종료하려면 q를 입력한 뒤 Enter를 누르세요.');
  }
  console.error(`Amatta collector ready (127.0.0.1, ${evidence}).`);
}

run(...process.argv.slice(2)).catch((error) => {
  console.error('Amatta collector startup failed.', error.code ?? '');
  process.exitCode = 1;
});
