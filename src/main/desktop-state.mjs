import { createHash } from 'node:crypto';
import { open } from 'node:fs/promises';
import { get } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { isSessionIdentity, isSessionIdPart, sameSession } from '../domain/observation.mjs';
import { withStatusText } from './session-status.mjs';

const maxStateBytes = 16 * 1024 * 1024;
const invalidState = '수집기가 보낸 데이터를 읽을 수 없어요. 수집기 버전을 확인해 주세요.';

export async function readSmallJson(file) {
  const handle = await open(file, 'r');
  try {
    const bytes = Buffer.alloc(4097);
    const { bytesRead } = await handle.read(bytes);
    if (bytesRead === bytes.length) throw new Error('File too large');
    return JSON.parse(bytes.toString('utf8', 0, bytesRead).replace(/^\uFEFF/u, ''));
  } finally {
    await handle.close();
  }
}

// Project only the collector fields used by the desktop. In particular, an
// unknown field on a session, observation or request must not cross the bridge.
function invalid() {
  throw new Error(invalidState);
}

function string(value) {
  if (typeof value !== 'string') invalid();
  return value;
}

function sequence(value) {
  if (!Number.isSafeInteger(value) || value < 1) invalid();
  return value;
}

function date(value) {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) invalid();
  return value;
}

const oneOf = (...allowed) => value => allowed.includes(value) ? value : invalid();
const nullable = read => value => value === null ? null : read(value);
const optional = read => value => value === undefined ? undefined : read(value);
const list = read => value => Array.isArray(value) ? value.map(read) : invalid();
const sessionIdPart = value => isSessionIdPart(value) ? value : invalid();

function object(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
  return value;
}

function fields(schema) {
  const entries = Object.entries(schema);
  return value => {
    object(value);
    const result = {};
    for (const [key, read] of entries) {
      const field = read(value[key]);
      if (field !== undefined) result[key] = field;
    }
    return result;
  };
}

const observedFields = {
  kind: string, sourceEvent: string, sequence, receivedAt: date,
  toolId: string, channel: string, nativeSessionId: string,
  nativeTurnId: optional(string), agentId: optional(string), nativeRequestId: optional(string),
  toolName: optional(string), toolUseId: optional(string),
};
const observation = fields(observedFields);
const activity = fields({ ...observedFields, disposition: oneOf('applied', 'historical') });
const scopeFields = {
  execution: oneOf('working', 'ended', 'interrupted', 'unknown'),
  attention: oneOf('approval', 'input', 'review', 'none'),
  waiting: oneOf('confirmed', 'unknown'),
};
const turn = fields({
  ...scopeFields, nativeTurnId: optional(string), agentId: optional(string), lastObservation: observation,
});
const request = fields({
  sequence, type: oneOf('approval', 'input'), receivedAt: date,
  nativeTurnId: optional(string), nativeRequestId: optional(string), agentId: optional(string),
  waiting: oneOf('confirmed', 'unknown', 'no'), resolution: oneOf('resolved', 'unknown'),
  waitingObservedAt: optional(date),
});
const summaryFields = {
  ...scopeFields, toolId: sessionIdPart, sessionNamespace: sessionIdPart, nativeSessionId: sessionIdPart,
  channels: list(string), currentTurnId: nullable(string), statusText: string,
  turnStartedAt: optional(date),
  freshness: oneOf('recent', 'stale', 'unverified'), lastObservedAt: nullable(date),
  lastReceivedAt: nullable(date), lastObservation: nullable(observation),
  projectRef: optional(string), projectPath: optional(value => string(value).replaceAll('\\', '/')),
  historyTruncated: optional(oneOf(true, false)), requestTrackingLimited: optional(oneOf(true, false)),
  revision: optional(sequence), latestActivity: optional(activity),
};
const sessionSummary = fields(summaryFields);
const desktopSession = fields({
  ...summaryFields,
  recentActivity: optional(list(activity)),
  turns: list(turn), unassigned: list(turn), requests: list(request),
});
const feature = fields({
  status: oneOf('지원', '일부 지원', '미지원', '미검증'), detail: optional(string),
});
const capability = fields({
  toolId: string, channel: string, adapterVersion: string, displayName: optional(string),
  validatedWith: fields({ cliVersion: string, environment: string }),
  features: value => Object.fromEntries(Object.entries(object(value)).map(([name, item]) => [name, feature(item)])),
});
const summarySnapshot = fields({
  evidence: oneOf('live', 'synthetic'), runId: sessionIdPart, capabilities: list(capability),
  sessions: list(value => withStatusText(sessionSummary(value))),
  sessionTrackingLimited: oneOf(true, false),
});

function getLocalResponse({ port, token }, path, signal) {
  return new Promise((resolve, reject) => {
    // A native HTTP request goes directly to this IPv4 loopback address and
    // never follows redirects carrying the collector's credential.
    get({ hostname: '127.0.0.1', port, path, agent: false, signal,
      headers: { authorization: 'Bearer ' + token } }, resolve).on('error', reject);
  });
}

async function readConnection(file) {
  const connection = await readSmallJson(file);
  if (!Number.isInteger(connection?.port) || connection.port < 1 || connection.port > 65535 ||
      typeof connection.token !== 'string' || !/^[0-9a-f]{64}$/u.test(connection.token)) invalid();
  return connection;
}

const noticeEvent = fields({
  runId: string, evidence: oneOf('live', 'synthetic'), sequence,
  kind: oneOf('approval-signal', 'approval-request', 'input-signal', 'input-request', 'stop-signal'),
  toolId: string, sessionNamespace: string, nativeSessionId: string, displayName: string,
  projectName: optional(string), toolName: optional(string), nativeTurnId: optional(string),
  nativeRequestId: optional(string), waiting: optional(oneOf('confirmed', 'unknown', 'no')),
  requestSequence: optional(sequence),
});

async function consumeNotices(response, onEvent) {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let pending = '';
  for await (const chunk of response) {
    const lines = (pending + decoder.decode(chunk, { stream: true })).split('\n');
    pending = lines.pop();
    if (pending.length > 8192) invalid();
    for (const line of lines) {
      if (line.length > 8192) invalid();
      const event = noticeEvent(JSON.parse(line));
      await onEvent(event);
    }
  }
}

// Reconnect to the latest connection file. Each new subscription begins with
// the next event, including after an application or collector restart.
export function watchNotificationEvents(connectionFile, onEvent, onStatus = () => {}) {
  const lifetime = new AbortController();
  let lastStatus;
  function report(status) {
    if (!lifetime.signal.aborted && status !== lastStatus) {
      lastStatus = status;
      onStatus(status);
    }
  }
  async function watch() {
    while (!lifetime.signal.aborted) {
      let response;
      try {
        const connection = await readConnection(connectionFile);
        const opening = new AbortController();
        const timeout = setTimeout(() => opening.abort(), 2500);
        try {
          response = await getLocalResponse(connection, '/notification-events', AbortSignal.any([lifetime.signal, opening.signal]));
        } finally {
          clearTimeout(timeout);
        }
        if (response.statusCode === 404) {
          report('unsupported');
        } else if (response.statusCode === 200 && response.headers['content-type']?.split(';')[0] === 'application/x-ndjson') {
          report('connected');
          await consumeNotices(response, onEvent);
          report('unavailable');
        } else {
          report('unavailable');
        }
      } catch {
        report('unavailable');
      } finally {
        response?.destroy();
      }
      await delay(1000, undefined, { signal: lifetime.signal }).catch(() => {});
    }
  }
  void watch();
  return () => lifetime.abort();
}

const missingRoute = Symbol('missingRoute');
const authenticationError = '수집기 인증에 실패했어요. 실행 중인 수집기의 연결 파일을 확인해 주세요.';

async function readJsonRoute(connection, path, signal) {
  const response = await getLocalResponse(connection, path, signal);
  try {
    if (response.statusCode === 404) return missingRoute;
    if (response.statusCode === 401 || response.statusCode === 403) throw new Error(authenticationError);
    if (response.statusCode !== 200) throw new Error('Collector response failed');
    if (Number(response.headers['content-length']) > maxStateBytes) invalid();
    if (response.headers['content-type']?.split(';')[0].trim() !== 'application/json') invalid();
    const chunks = [];
    let bytes = 0;
    for await (const chunk of response) {
      bytes += chunk.length;
      if (bytes > maxStateBytes) invalid();
      chunks.push(chunk);
    }
    try {
      return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, bytes)));
    } catch {
      invalid();
    }
  } finally {
    response.destroy();
  }
}

async function readLegacyState(connection, signal) {
  let value = await readJsonRoute(connection, '/desktop-state', signal);
  if (value === missingRoute) value = await readJsonRoute(connection, '/state', signal);
  object(value);
  // First-generation collectors have no run ID. Use a one-way, per-connection
  // generation marker so a replaced collector cannot fill a stale detail view.
  const runId = value.runId === undefined
    ? 'legacy-' + createHash('sha256').update(connection.token).digest('hex') : sessionIdPart(value.runId);
  if (!Array.isArray(value.sessions)) invalid();
  return { ...value, runId };
}

export async function readDesktopState(connectionFile) {
  let message = '연결 파일을 읽을 수 없어요. 수집기가 실행 중인지 확인해 주세요.';
  try {
    const connection = await readConnection(connectionFile);
    message = '수집기가 실행 중인지 확인한 뒤 다시 연결해 주세요.';
    const signal = AbortSignal.timeout(2500);
    let value = await readJsonRoute(connection, '/desktop-summary', signal);
    if (value === missingRoute) {
      const legacy = await readLegacyState(connection, signal);
      const sessions = legacy.sessions.map(item => {
        if (!Array.isArray(item?.turns) || !Array.isArray(item.unassigned) || !Array.isArray(item.requests)) invalid();
        return { ...item, latestActivity: item.recentActivity?.[0] };
      });
      value = { ...legacy, sessions, sessionTrackingLimited: false };
    }
    return { connection: 'connected', ...summarySnapshot(value) };
  } catch (error) {
    if (error.message === authenticationError || error.message === invalidState) message = error.message;
    return { connection: 'unavailable', evidence: null, sessions: [], capabilities: [], message };
  }
}

export async function readSessionDetail(connectionFile, identity, expectedRunId, captured = []) {
  if (!isSessionIdentity(identity) || (expectedRunId !== null && !isSessionIdPart(expectedRunId))) {
    throw new Error('어떤 세션인지 확인할 수 없어요.');
  }
  try {
    const connection = await readConnection(connectionFile);
    const signal = AbortSignal.timeout(2500);
    let value = await readJsonRoute(connection, '/desktop-session?' + new URLSearchParams(identity), signal);
    if (value === missingRoute) {
      const legacy = await readLegacyState(connection, signal);
      value = { runId: legacy.runId, session: legacy.sessions.find(item => sameSession(object(item), identity)) ?? null };
    }
    object(value);
    if (sessionIdPart(value.runId) !== expectedRunId || value.session === null) return null;
    const session = withStatusText(desktopSession(value.session));
    if (!sameSession(session, identity)) invalid();
    const displayedThrough = Math.max(session.lastObservation?.sequence ?? 0,
      session.recentActivity?.[0]?.sequence ?? 0);
    const ids = captured.filter(receipt => receipt.runId === value.runId && sameSession(receipt.identity, session) &&
      receipt.sequence <= displayedThrough).map(receipt => receipt.id);
    if (ids.length) session.widgetReminderIds = ids;
    return session;
  } catch {
    // Do not expose connection-file or network diagnostics across IPC.
    throw new Error('세션 기록을 불러오지 못했어요.');
  }
}

export async function readProjectPath(connectionFile, identity) {
  if (!Array.isArray(identity) || identity.length !== 3) return null;
  const [toolId, sessionNamespace, nativeSessionId] = identity;
  const target = { toolId, sessionNamespace, nativeSessionId };
  if (!isSessionIdentity(target)) return null;
  const { sessions } = await readDesktopState(connectionFile);
  return sessions.find(session => sameSession(session, target))?.projectPath || null;
}
