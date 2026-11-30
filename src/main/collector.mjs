import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { closeSync, fstatSync, lstatSync, openSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { win32 } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { adaptHook as adaptCodexHook, codexDisplayName, codexHookCapabilities } from '../adapters/codex/hook.mjs';
import { adaptHook as adaptClaudeHook, claudeDisplayName, claudeHookCapabilities } from '../adapters/claude-code/hook.mjs';
import { createSessionStore } from '../domain/session-store.mjs';
import { isSessionIdentity } from '../domain/observation.mjs';
import { notificationType } from '../domain/notification-policy.mjs';

const maxBodyBytes = 128 * 1024;
const hookAdapters = new Map([
  ['codex', { adapt: adaptCodexHook, displayName: codexDisplayName, capabilities: codexHookCapabilities }],
  ['claude-code', { adapt: adaptClaudeHook, displayName: claudeDisplayName, capabilities: claudeHookCapabilities }],
]);
const capabilities = [...hookAdapters.values()].map(adapter => adapter.capabilities);
const desktopCapabilities = [...hookAdapters.values()].map(adapter => ({ ...adapter.capabilities, displayName: adapter.displayName }));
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
  } else if (session.attention === 'input') {
    statusText = '입력 요청 발생 · 현재 대기 여부와 해소 여부 미확인';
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

// This feed has no replay buffer. A slow/closed consumer cannot delay a Hook.
function createNotificationFeed() {
  const runId = randomUUID();
  const clients = new Set();
  return {
    runId,
    subscribe(response) {
      response.writeHead(200, {
        'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'Connection': 'keep-alive',
      });
      response.setTimeout(0);
      response.flushHeaders();
      clients.add(response);
      response.once('close', () => clients.delete(response));
      response.on('error', () => response.destroy());
    },
    publish(event, { sessionNamespace, projectPath, waiting, requestSequence }) {
      if (!clients.size || !notificationType(event.kind)) return;
      const line = JSON.stringify({
        runId, evidence: event.evidence, sequence: event.sequence, kind: event.kind,
        toolId: event.toolId, displayName: hookAdapters.get(event.toolId).displayName, sessionNamespace, nativeSessionId: event.nativeSessionId,
        projectName: projectPath ? win32.basename(projectPath).slice(0, 128) : undefined, waiting,
        nativeRequestId: event.nativeRequestId, nativeTurnId: event.nativeTurnId, toolName: event.toolName,
        requestSequence: event.nativeRequestId ? requestSequence : undefined,
      }) + '\n';
      for (const response of clients) {
        if (!response.write(line)) response.destroy();
      }
    },
    close() {
      for (const response of clients) response.end();
      clients.clear();
    },
  };
}

async function collect(request, response, { token, evidence, projectReference, store, writeRecord, notificationFeed }) {
  // Close each short-lived connection, including rejected or oversized requests.
  response.setHeader('Connection', 'close');
  const finish = (status) => response.writeHead(status).end();
  const desktop = request.url === '/desktop-state';
  const summary = request.url === '/desktop-summary';
  const detail = request.url === '/desktop-session' || request.url.startsWith('/desktop-session?');
  const readState = request.method === 'GET' && (request.url === '/state' || desktop || summary || detail);
  const subscribe = request.method === 'GET' && request.url === '/notification-events';
  if (!readState && !subscribe && (request.method !== 'POST' || request.url !== '/events')) return finish(404);
  if (request.headers.authorization !== `Bearer ${token}`) return finish(401);
  if (subscribe) return notificationFeed.subscribe(response);
  if (readState) {
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.setHeader('Cache-Control', 'no-store');
    if (detail) {
      const query = new URLSearchParams(request.url.slice('/desktop-session?'.length));
      const identity = Object.fromEntries(query);
      if (query.size !== 3 || !isSessionIdentity(identity)) return finish(400);
      const session = store.sessionDetail(identity);
      response.end(JSON.stringify({ runId: notificationFeed.runId, session: session && withStatusText(session) }));
      return;
    }
    const listing = summary ? store.listSessions() : { sessions: store.snapshot({ desktop }) };
    response.end(JSON.stringify({ ...listing, evidence, runId: desktop || summary ? notificationFeed.runId : undefined,
      capabilities: desktop || summary ? desktopCapabilities : capabilities, sessions: listing.sessions.map(withStatusText) }));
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
  const adapter = hookAdapters.get(envelope?.toolId);
  if (!adapter || envelope.channel !== 'hook') return finish(422);
  if ('deliveryId' in envelope &&
      (typeof envelope.deliveryId !== 'string' || !deliveryIdPattern.test(envelope.deliveryId))) return finish(422);
  if ('forwardedAt' in envelope && !isForwardedAt(envelope.forwardedAt)) return finish(422);
  let projectPath;
  const observation = adapter.adapt(envelope.payload, (cwd) => {
    if (win32.isAbsolute(cwd)) projectPath = cwd;
    return projectReference(cwd);
  });
  if (!observation) return finish(422);

  const record = { evidence, receivedAt: new Date().toISOString(), ...observation };
  if (envelope.deliveryId) record.deliveryId = envelope.deliveryId;
  if (envelope.forwardedAt) record.forwardedAt = envelope.forwardedAt;
  const { disposition, session } = store.apply(record, { projectPath, onApplied: notificationFeed.publish });
  const state = { disposition, session: session && withStatusText(session) };
  if (writeRecord) await writeRecord({ ...record, state });
  finish(204);
}

export async function startCollector(connectionFile, { evidence = 'live', writeRecord, store = createSessionStore() } = {}) {
  const token = randomBytes(32).toString('hex');
  const projectKey = randomBytes(32);
  const projectReference = (cwd) => createHmac('sha256', projectKey).update(cwd).digest('hex').slice(0, 24);
  const context = { token, evidence, projectReference, store, writeRecord, notificationFeed: createNotificationFeed() };
  const server = createServer({
    headersTimeout: 3000, requestTimeout: 3000, connectionsCheckingInterval: 1000,
  }, (req, res) => {
    collect(req, res, context).catch(() => res.destroy());
  });
  server.setTimeout(3000);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const connection = JSON.stringify({ port: server.address().port, token, pid: process.pid });
  let release;
  try {
    const fd = openSync(connectionFile, 'wx', 0o600);
    try {
      const created = fstatSync(fd, { bigint: true });
      release = () => {
        try {
          const current = lstatSync(connectionFile, { bigint: true });
          if (current.dev === created.dev && current.ino === created.ino) unlinkSync(connectionFile);
        } catch {
          // The operator may have already removed the connection file.
        }
      };
      writeFileSync(fd, connection);
    } finally {
      closeSync(fd);
    }
  } catch (error) {
    server.close();
    release?.();
    throw error;
  }
  process.once('exit', release);
  let closing;
  const close = () => {
    if (!closing) {
      context.notificationFeed.close();
      closing = new Promise(resolve => server.close(resolve));
      server.closeAllConnections();
    }
    return closing;
  };
  server.once('close', () => {
    process.removeListener('exit', release);
    release();
  });
  return { close };
}

async function run(connectionFile, evidence) {
  if (process.argv.length !== 4 || !['synthetic', 'live'].includes(evidence)) {
    console.error('Usage: node src/main/collector.mjs <connection-file> <synthetic|live>');
    process.exitCode = 1;
    return;
  }
  const writeRecord = record => new Promise((resolve, reject) => {
    process.stdout.write(JSON.stringify(record) + '\n', error => error ? reject(error) : resolve());
  });
  const collector = await startCollector(connectionFile, { evidence, writeRecord });
  let terminal;
  const close = () => {
    terminal?.close();
    void collector.close();
  };
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
  if (process.stdin.isTTY) {
    terminal = createInterface({ input: process.stdin, terminal: false });
    terminal.on('line', (line) => {
      if (line.trim() === 'q') close();
    });
    console.error('종료하려면 q를 입력한 뒤 Enter를 누르세요.');
  }
  console.error(`Amatta collector ready (127.0.0.1, ${evidence}).`);
}

if (!process.versions.electron && (import.meta.main ?? (process.argv[1] &&
    pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url))) {
  run(...process.argv.slice(2)).catch((error) => {
    console.error('Amatta collector startup failed.', error.code ?? '');
    process.exitCode = 1;
  });
}
