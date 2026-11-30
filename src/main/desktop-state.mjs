import { open } from 'node:fs/promises';
import { get } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';

const maxStateBytes = 16 * 1024 * 1024;
const invalidState = '수집기 상태 형식을 확인할 수 없습니다. 수집기 버전을 확인해 주세요.';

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
const desktopSession = fields({
  ...scopeFields, toolId: string, sessionNamespace: string, nativeSessionId: string,
  channels: list(string), currentTurnId: nullable(string), statusText: string,
  freshness: oneOf('recent', 'stale', 'unverified'), lastObservedAt: nullable(date),
  lastReceivedAt: nullable(date), lastObservation: nullable(observation),
  projectRef: optional(string), projectPath: optional(value => string(value).replaceAll('\\', '/')),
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
const snapshot = fields({
  evidence: oneOf('live', 'synthetic'), runId: optional(string), capabilities: list(capability), sessions: list(desktopSession),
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
  kind: oneOf('approval-signal', 'approval-request', 'input-request', 'stop-signal'),
  toolId: string, sessionNamespace: string, nativeSessionId: string, displayName: string,
  projectName: optional(string), toolName: optional(string), nativeTurnId: optional(string),
  nativeRequestId: optional(string), waiting: optional(oneOf('confirmed', 'unknown', 'no')),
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

export async function readDesktopState(connectionFile) {
  let message = '수집기 연결 파일을 확인할 수 없습니다. 수집기를 실행해 주세요.';
  try {
    const connection = await readConnection(connectionFile);

    message = '수집기에 연결할 수 없습니다. 수집기의 실행 상태를 확인해 주세요.';
    const signal = AbortSignal.timeout(2500);
    let response = await getLocalResponse(connection, '/desktop-state', signal);
    if (response.statusCode === 404) {
      response.destroy();
      response = await getLocalResponse(connection, '/state', signal);
    }
    try {
      if (response.statusCode === 401 || response.statusCode === 403) {
        message = '수집기 인증에 실패했습니다. 현재 수집기의 연결 파일을 확인해 주세요.';
      }
      if (response.statusCode !== 200) throw new Error('Collector response failed');
      message = invalidState;
      if (response.headers['content-type']?.split(';')[0].trim() !== 'application/json') invalid();
      const chunks = [];
      let bytes = 0;
      for await (const chunk of response) {
        bytes += chunk.length;
        if (bytes > maxStateBytes) invalid();
        chunks.push(chunk);
      }
      const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, bytes)));
      return { connection: 'connected', ...snapshot(value) };
    } finally {
      response.destroy();
    }
  } catch {
    return { connection: 'unavailable', evidence: null, sessions: [], capabilities: [], message };
  }
}

export async function readProjectPath(connectionFile, identity) {
  if (!Array.isArray(identity) || identity.length !== 3 ||
      !identity.every(part => typeof part === 'string' && part.length > 0 && part.length <= 256)) return null;
  const { sessions } = await readDesktopState(connectionFile);
  const [tool, namespace, id] = identity;
  return sessions.find(s => s.toolId === tool && s.sessionNamespace === namespace &&
    s.nativeSessionId === id)?.projectPath || null;
}
