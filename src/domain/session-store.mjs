// Each store belongs to one collector run. A snapshot is a read-only copy for callers.
const requestKinds = new Map([
  ['approval-signal', 'approval'],
  ['input-signal', 'input'],
  ['approval-request', 'approval'],
  ['input-request', 'input'],
]);
const lifecycleKinds = new Set(['session-start', 'session-end']);
export const sessionRetention = Object.freeze({
  sessions: 64, pastScopes: 50, recentActivity: 30, requests: 128,
  dedupKeys: 1024, resolutionMarkers: 128, channels: 8, endedMs: 24 * 60 * 60_000,
});

function orderTime(event) {
  return Date.parse(event.sourceAt ?? event.forwardedAt ?? event.receivedAt);
}

function makeScope({ nativeTurnId, agentId }) {
  return {
    nativeTurnId, agentId, lastObservation: null, execution: 'unknown', retired: false, latestTime: null,
    requests: new Map(), prompt: null,
    confirmed: { approval: 0, input: 0 },
  };
}

// Receipt time measures freshness but ordering an old redelivery by its new
// receipt would resurrect it. Compare source and forwarding clocks separately.
function occurrence(event) {
  return {
    source: event.sourceAt ? Date.parse(event.sourceAt) : -Infinity,
    forwarded: event.forwardedAt ? Date.parse(event.forwardedAt) : -Infinity,
  };
}

function includeTime(floor, stamp) {
  if (!floor) return stamp;
  return { source: Math.max(floor.source, stamp.source), forwarded: Math.max(floor.forwarded, stamp.forwarded) };
}

function orderedAfter(stamp, floor) {
  if (!floor) return true;
  if (Number.isFinite(stamp.source) && Number.isFinite(floor.source)) return stamp.source > floor.source;
  if (Number.isFinite(stamp.forwarded) && Number.isFinite(floor.forwarded)) return stamp.forwarded > floor.forwarded;
  return Number.isFinite(stamp.source) || Number.isFinite(stamp.forwarded);
}

function isBoundary(event) {
  return !event.agentId && (event.kind === 'prompt-submit' || event.kind === 'session-start');
}

function duplicateKeys(event) {
  const { channel, agentId, nativeTurnId, nativeEventId, deliveryId, kind } = event;
  const keys = [];
  if (deliveryId) keys.push(['delivery', channel, deliveryId]);
  if (nativeEventId) keys.push(['event', nativeEventId]);
  if (nativeTurnId) {
    const scope = [kind, agentId, nativeTurnId];
    if (kind === 'prompt-submit') keys.push(scope);
    if ((kind === 'tool-start' || kind === 'tool-finish') && event.toolUseId) {
      keys.push([...scope, event.toolUseId]);
    }
  }
  if (event.nativeRequestId && (requestKinds.has(kind) || kind === 'request-resolved')) {
    keys.push([kind, agentId, nativeTurnId, event.nativeRequestId]);
  }
  return keys.map(key => JSON.stringify(key));
}

function isDuplicate(session, scope, event, stamp) {
  const keys = duplicateKeys(event);
  const known = keys.some(key => session.seen.has(key));
  for (const key of keys) if (!session.seen.has(key)) session.seen.set(key, stamp);
  while (session.seen.size > sessionRetention.dedupKeys) {
    const [oldest, timestamp] = session.seen.entries().next().value;
    session.seen.delete(oldest);
    session.dedupFloor = includeTime(session.dedupFloor, timestamp);
  }
  // The same turn can stop again after further activity. Anonymous approvals can
  // recur even with no intervening event, so they have no content-based key.
  const previous = scope.lastObservation;
  const previousTime = previous?.sourceAt ?? previous?.forwardedAt;
  const eventTime = event.sourceAt ?? event.forwardedAt;
  const distinctTimes = previousTime && eventTime && Date.parse(previousTime) !== Date.parse(eventTime);
  const repeatedStop = event.nativeTurnId && !event.nativeEventId && event.kind === 'stop-signal'
    && previous?.kind === 'stop-signal' && previous.stopHookActive === event.stopHookActive && !distinctTimes;
  const head = session.lastObservation;
  const repeatedLifecycle = !event.agentId && !event.nativeEventId && lifecycleKinds.has(event.kind)
    && event.kind === head?.kind && event.startSource === head.startSource
    && event.nativeTurnId === head.nativeTurnId;
  return known || repeatedStop || repeatedLifecycle;
}

function markerKey(agentId, turn, id) {
  return JSON.stringify([agentId, turn, id]);
}

function markResolution(session, key) {
  session.resolutionMarkers.add(key);
  if (session.resolutionMarkers.size <= sessionRetention.resolutionMarkers) return;
  session.resolutionMarkers.delete(session.resolutionMarkers.values().next().value);
  session.lostResolutions = true;
  session.requestTrackingLimited = true;
}

function updateResolution(session, scope, request, candidates = 0) {
  if (request.waiting === 'confirmed') scope.confirmed[request.type]--;
  if (session.exactResolutions.has(request) || (candidates === 1 && !session.lostRequestIds)) {
    request.waiting = 'no';
    request.resolution = 'resolved';
  } else {
    // With multiple candidates, the resolution could belong to any of them.
    request.waiting = request.waitingObservedAt && candidates === 0 && !session.lostResolutions ? 'confirmed' : 'unknown';
    request.resolution = 'unknown';
  }
  if (request.waiting === 'confirmed') scope.confirmed[request.type]++;
}

function observeRequest(session, scope, event) {
  const { kind, nativeRequestId } = event;
  const type = requestKinds.get(kind);
  if (!type && kind !== 'request-resolved') return scope;
  const idKey = JSON.stringify([event.agentId, nativeRequestId]);
  const matches = session.requestScopes.get(idKey) ?? new Set();
  if (kind === 'request-resolved') {
    if (!event.nativeTurnId) {
      markResolution(session, markerKey(event.agentId, undefined, nativeRequestId));
      if (session.lostRequestIds) session.requestTrackingLimited = true;
      for (const match of matches) {
        updateResolution(session, match, match.requests.get(nativeRequestId), matches.size);
      }
      if (matches.size === 1 && !session.lostRequestIds) return matches.values().next().value;
    } else {
      const request = scope.requests.get(nativeRequestId);
      if (request) {
        session.exactResolutions.add(request);
        updateResolution(session, scope, request);
      } else {
        markResolution(session, markerKey(event.agentId, event.nativeTurnId, nativeRequestId));
      }
    }
    return scope;
  }
  // Sequences are collector-local numbers. Native IDs are strings from the source.
  const key = nativeRequestId ?? event.sequence;
  const request = scope.requests.get(key) ?? {
    sequence: event.sequence, type, nativeTurnId: scope.nativeTurnId, nativeRequestId,
    agentId: scope.agentId, receivedAt: event.receivedAt, waiting: 'unknown', resolution: 'unknown',
  };
  if (kind === 'approval-request' || kind === 'input-request') request.waitingObservedAt = event.receivedAt;
  if (!scope.requests.has(key)) session.requestCount++;
  scope.requests.set(key, request);
  if (nativeRequestId) {
    matches.add(scope);
    session.requestScopes.set(idKey, matches);
    // Late delivery can supply a previously missing request or reveal that an
    // unscoped resolution was ambiguous. Exact turn-scoped resolutions survive.
    const exact = markerKey(event.agentId, event.nativeTurnId, nativeRequestId);
    if (event.nativeTurnId && session.resolutionMarkers.delete(exact)) session.exactResolutions.add(request);
    if (session.resolutionMarkers.has(markerKey(event.agentId, undefined, nativeRequestId))) {
      for (const match of matches) {
        updateResolution(session, match, match.requests.get(nativeRequestId), matches.size);
      }
    } else {
      updateResolution(session, scope, request);
    }
  }
  return scope;
}

function forgetRequest(session, scope, key, request) {
  scope.requests.delete(key);
  session.requestCount--;
  if (request.waiting === 'confirmed') scope.confirmed[request.type]--;
  if (request.nativeRequestId) {
    // A later turnless resolution may now have an unretained candidate.
    session.lostRequestIds = true;
    scope.lostRequestIds = true;
    const id = JSON.stringify([scope.agentId, request.nativeRequestId]);
    const matches = session.requestScopes.get(id);
    matches.delete(scope);
    if (!matches.size) session.requestScopes.delete(id);
  }
}

function trimHistory(session) {
  const limit = sessionRetention.pastScopes + Number(Boolean(session.current));
  while (session.scopes.size > limit) {
    // Insertion order is first observation. Never retire the current turn for
    // inactivity or because a delayed event created another scope.
    const [key, oldest] = [...session.scopes].find(([, scope]) => scope !== session.current);
    for (const [id, request] of oldest.requests) {
      if (request.nativeRequestId && request.resolution !== 'resolved') session.requestTrackingLimited = true;
      forgetRequest(session, oldest, id, request);
    }
    session.scopes.delete(key);
    session.scopeFloor = includeTime(session.scopeFloor, oldest.latestTime);
    session.historyTruncated = true;
  }
  if (session.requestCount <= sessionRetention.requests) return;
  // Prefer historical records, then non-confirmed records from the current
  // turn. If all current slots carry confirmed waits, keep the older waits.
  const scopes = [...session.scopes.values()].filter(scope => scope !== session.current);
  if (session.current) scopes.push(session.current);
  for (const scope of scopes) {
    if (!scope.requests.size) continue;
    const entries = [...scope.requests];
    const [id, request] = scope === session.current
      ? entries.find(([, record]) => record.waiting !== 'confirmed') ?? entries.at(-1) : entries[0];
    forgetRequest(session, scope, id, request);
    session.historyTruncated = true;
    session.requestTrackingLimited = true;
    break;
  }
}

function executionAfter(event, execution) {
  switch (event.kind) {
    case 'prompt-submit':
    case 'work-resumed':
    case 'tool-start':
    case 'tool-finish': return 'working';
    case 'interrupt': return 'interrupted';
    case 'session-end': return 'ended';
    case 'request-resolved': return execution;
    default: return 'unknown';
  }
}

function scopeAttention(scope, last) {
  // Select a representative reason. All the individually observed requests are
  // still available even after subsequent tool activity or a stop signal.
  if (scope?.confirmed.approval) return { attention: 'approval', waiting: 'confirmed' };
  if (scope?.confirmed.input) return { attention: 'input', waiting: 'confirmed' };
  let attention = 'none';
  if (last?.kind === 'approval-signal') attention = 'approval';
  if (last?.kind === 'input-signal') attention = 'input';
  if (last?.kind === 'stop-signal') attention = 'review';
  return { attention, waiting: 'unknown' };
}

function summary(session, now, staleAfterMs) {
  const last = session.lastObservation;
  const lastObservedAt = last?.receivedAt ?? null;
  let freshness = 'unverified';
  if (last) freshness = now - Date.parse(lastObservedAt) >= staleAfterMs ? 'stale' : 'recent';
  return {
    toolId: session.toolId, sessionNamespace: session.sessionNamespace,
    nativeSessionId: session.nativeSessionId, projectRef: session.project?.ref,
    channels: [...session.channels], currentTurnId: session.current?.nativeTurnId ?? null,
    turnStartedAt: session.current?.prompt?.receivedAt,
    execution: session.execution, ...scopeAttention(session.current, last),
    freshness, lastObservedAt, lastReceivedAt: session.lastReceivedAt, lastObservation: last,
    revision: session.revision, historyTruncated: session.historyTruncated,
    requestTrackingLimited: session.requestTrackingLimited,
  };
}

function turnAfterResume(session, resume) {
  if (!resume.sourceAt && !resume.forwardedAt) return null;
  let latest = orderTime(resume);
  let selected = null;
  for (const scope of session.scopes.values()) {
    const prompt = scope.prompt;
    if (scope.agentId || scope.retired || !prompt || (!prompt.sourceAt && !prompt.forwardedAt)) continue;
    const time = orderTime(prompt);
    if (time > latest) {
      latest = time;
      selected = scope;
    } else if (time === latest) {
      selected = null;
    }
  }
  return selected;
}

function observeLifecycle(session, scope, event) {
  const last = session.lastObservation;
  if (last && orderTime(event) < orderTime(last)) return false;
  if (event.nativeTurnId && session.current?.nativeTurnId
      && event.nativeTurnId !== session.current.nativeTurnId) return false;
  if (event.nativeTurnId && scope.retired) return false;
  // Only an explicit resume can reopen a known ended instance. A late startup
  // record (or compaction hook) must not reset activity already seen for this session.
  if (event.kind === 'session-start' && last && event.startSource !== 'resume') return false;
  if (session.current) session.current.retired = true;
  // Keep unattributed evidence from the previous instance for inspection.
  // A fresh unassigned scope can now collect events that still lack a turn ID.
  const unassignedKey = JSON.stringify([null, null]);
  const unassigned = session.scopes.get(unassignedKey);
  if (unassigned?.lastObservation) {
    unassigned.retired = true;
    session.scopes.delete(unassignedKey);
    session.scopes.set(event.sequence, unassigned);
  }
  session.current = null;
  session.execution = executionAfter(event, session.execution);
  session.lastObservation = event;
  if (event.startSource === 'resume') {
    // Events received while the session still appeared ended are retained. A
    // delayed resume can now place them when their occurrence times establish order.
    const current = turnAfterResume(session, event);
    if (current) {
      session.current = current;
      session.execution = current.execution;
      session.lastObservation = current.lastObservation;
    }
  }
  return true;
}

function canBecomeCurrent(session, scope, event) {
  if (scope.agentId || scope.retired || session.execution === 'ended') return false;
  const last = session.lastObservation;
  if (session.current === scope) return true;
  if (!session.current?.nativeTurnId) {
    if (last && orderTime(event) < orderTime(last)) return false;
    // On resume without a new turn boundary, an unseen turn can still be from
    // before the previous instance ended.
    return last?.startSource !== 'resume' || event.kind === 'prompt-submit';
  }
  // A stop/tool/request with an unfamiliar or absent turn ID gives no order
  // relative to the known current turn. Opaque native IDs are never sorted.
  const boundary = session.current.prompt ?? last;
  return scope.nativeTurnId && event.kind === 'prompt-submit' && orderTime(event) > orderTime(boundary);
}

/** Start with no replay or persistent state. Freshness measures observation age only. */
export function createSessionStore({ staleAfterMs = 5 * 60_000 } = {}) {
  const sessions = new Map();
  let sequence = 0;
  // Different tools have independent clocks and can reuse the same native IDs.
  // Keep a bounded number of independent histories. Additional adapter IDs
  // share one conservative boundary without allocating an entry for each ID.
  const toolHistories = new Map();
  const overflowHistory = { floor: null };
  let sessionTrackingLimited = false;

  function historyFor(toolId) {
    let history = toolHistories.get(toolId);
    if (!history) {
      if (toolHistories.size >= sessionRetention.sessions) return overflowHistory;
      history = { floor: null };
      toolHistories.set(toolId, history);
    }
    return history;
  }

  function forgetSession(key, session) {
    sessions.delete(key);
    const history = session.toolHistory;
    history.floor = includeTime(history.floor, session.latestTime);
  }

  function expire(now) {
    for (const [key, session] of sessions) {
      if (session.endedAt !== null && now - session.endedAt >= sessionRetention.endedMs) forgetSession(key, session);
    }
  }

  function admit(event, stamp, key, namespace, history) {
    let floor = history.floor;
    let oldestEnded;
    if (sessions.size === sessionRetention.sessions) {
      for (const item of sessions) {
        if (item[1].endedAt !== null && (!oldestEnded || item[1].endedAt < oldestEnded[1].endedAt)) oldestEnded = item;
      }
      if (!oldestEnded) return null;
      if (oldestEnded[1].toolHistory === history) floor = includeTime(floor, oldestEnded[1].latestTime);
    }
    if (floor && (!isBoundary(event) || !orderedAfter(stamp, floor))) return null;
    if (oldestEnded) forgetSession(...oldestEnded);
    const session = {
      toolId: event.toolId, sessionNamespace: namespace, nativeSessionId: event.nativeSessionId,
      channels: new Set(), scopes: new Map(), seen: new Map(), requestScopes: new Map(),
      resolutionMarkers: new Set(), exactResolutions: new WeakSet(), requestCount: 0,
      current: null, execution: 'unknown', lastObservation: null, lastReceivedAt: null, recentActivity: [],
      endedAt: null, latestTime: null, toolHistory: history, scopeFloor: floor, dedupFloor: null, lostResolutions: false,
      lostRequestIds: false, historyTruncated: false, requestTrackingLimited: false, revision: 0,
    };
    sessions.set(key, session);
    return session;
  }

  /**
   * @param {import('./observation.mjs').Observation} event
   * @param {{projectPath?: string, onApplied?: Function}} options Display metadata and an optional live observer.
   */
  function apply(event, { projectPath, onApplied } = {}) {
    if ((event.kind === 'approval-request' || event.kind === 'input-request' || event.kind === 'request-resolved')
        && !event.nativeRequestId) throw new TypeError('Explicit request evidence requires nativeRequestId');
    const sessionNamespace = event.sessionNamespace ?? event.channel;
    const key = JSON.stringify([event.toolId, sessionNamespace, event.nativeSessionId]);
    const now = Date.parse(event.receivedAt);
    const stamp = occurrence(event);
    expire(now);
    const history = historyFor(event.toolId);
    const session = sessions.get(key) ?? admit(event, stamp, key, sessionNamespace, history);
    if (!session) {
      // An ignored session may send another hook after a slot becomes free.
      // Only an independently ordered session/turn start can admit it then.
      if ((!event.sourceAt && !event.forwardedAt) || orderedAfter(stamp, history.floor)) sessionTrackingLimited = true;
      history.floor = includeTime(history.floor, stamp);
      return { disposition: 'historical', session: null };
    }
    session.latestTime = includeTime(session.latestTime, stamp);
    if (session.channels.size < sessionRetention.channels || session.channels.has(event.channel)) session.channels.add(event.channel);
    else session.historyTruncated = true;
    const scopeKey = JSON.stringify([event.agentId, event.nativeTurnId]);
    let scope = session.scopes.get(scopeKey);
    const unscopedControl = !event.nativeTurnId && (lifecycleKinds.has(event.kind) || event.kind === 'request-resolved');
    const newRequest = requestKinds.has(event.kind) && !scope?.requests.has(event.nativeRequestId);
    const fullCurrent = scope && scope === session.current &&
      scope.confirmed.approval + scope.confirmed.input >= sessionRetention.requests;
    if (newRequest && (fullCurrent || (event.nativeRequestId && scope?.lostRequestIds))) {
      // Keep all current confirmed waits. A missing ID in a compacted scope
      // cannot safely be reported as a newly occurring request either.
      if (event.nativeRequestId) {
        scope.lostRequestIds = true;
        session.lostRequestIds = true;
      }
      if (!session.requestTrackingLimited) {
        session.historyTruncated = true;
        session.requestTrackingLimited = true;
        session.revision = ++sequence;
      }
      return { disposition: 'historical', session: structuredClone(summary(session, now, staleAfterMs)) };
    }
    const needsAnchor = session.scopeFloor &&
      (!scope || (!session.current && !scope.prompt && !scope.lastObservation));
    if (!orderedAfter(stamp, session.dedupFloor) || (needsAnchor &&
        (!(isBoundary(event) || unscopedControl) || !orderedAfter(stamp, session.scopeFloor)))) {
      if (duplicateKeys(event).some(key => session.seen.has(key))) {
        return { disposition: 'duplicate', session: structuredClone(summary(session, now, staleAfterMs)) };
      }
      // A fresh-looking request for an unplaced turn may be a late replay or
      // genuinely new. Report the tracking gap without changing current state.
      if ((requestKinds.has(event.kind) || event.kind === 'request-resolved') &&
          ((!event.sourceAt && !event.forwardedAt) ||
            (orderedAfter(stamp, session.scopeFloor) && orderedAfter(stamp, session.dedupFloor)))) {
        if (event.nativeRequestId) session.lostRequestIds = true;
        if (!session.requestTrackingLimited) {
          session.requestTrackingLimited = true;
          session.revision = ++sequence;
        }
      }
      return { disposition: 'historical', session: structuredClone(summary(session, now, staleAfterMs)) };
    }
    if (!scope) {
      scope = makeScope(event);
      session.scopes.set(scopeKey, scope);
    }
    scope.latestTime = includeTime(scope.latestTime, stamp);
    let disposition = 'duplicate';
    if (!isDuplicate(session, scope, event, stamp)) {
      const observation = { ...event, sequence: ++sequence };
      if (!session.lastReceivedAt || Date.parse(event.receivedAt) >= Date.parse(session.lastReceivedAt)) {
        session.lastReceivedAt = event.receivedAt;
      }
      disposition = 'historical';
      scope = observeRequest(session, scope, observation);
      const project = !event.agentId && event.projectRef
        ? { ref: event.projectRef, path: projectPath, time: orderTime(event) }
        : undefined;
      if (!event.agentId && lifecycleKinds.has(event.kind)) {
        if (observeLifecycle(session, scope, observation)) disposition = 'applied';
      } else {
        // If a turn's start arrives late, its newer activity already carries
        // the latest observed working directory for that turn.
        if (project && (!scope.project || project.time >= scope.project.time)) scope.project = project;
        const last = scope.lastObservation;
        // A turn's late initial submit must not undo a stop or later tool activity.
        const turnStart = event.kind === 'prompt-submit' && !!scope.nativeTurnId;
        if (turnStart) scope.prompt = observation;
        const newer = !last || (!turnStart && orderTime(event) >= orderTime(last));
        if (newer) {
          scope.execution = executionAfter(event, scope.execution);
          scope.lastObservation = observation;
        }
        const establishesTurn = turnStart && session.current !== scope
          && last && orderTime(observation) <= orderTime(last);
        if ((newer || establishesTurn) && canBecomeCurrent(session, scope, observation)) {
          if (session.current?.nativeTurnId && session.current !== scope) session.current.retired = true;
          session.current = scope;
          session.execution = scope.execution;
          session.lastObservation = scope.lastObservation;
          disposition = 'applied';
        }
      }
      if (disposition === 'applied') {
        session.project = session.current?.project ?? project ?? session.project;
        session.endedAt = session.execution === 'ended' ? session.endedAt ?? now : null;
      }
      session.revision = observation.sequence;
      session.recentActivity.unshift({ ...observation, disposition });
      if (session.recentActivity.length > sessionRetention.recentActivity) {
        session.recentActivity.pop();
        session.historyTruncated = true;
      }
      trimHistory(session);
      // A delayed resume or initial prompt can select existing evidence. Only
      // publish when this receipt itself became the current parent's evidence.
      if (onApplied && disposition === 'applied' && !event.agentId && session.lastObservation === observation) {
        const request = scope.requests.get(event.nativeRequestId ?? observation.sequence);
        if (!event.nativeRequestId || !requestKinds.has(event.kind) || request) {
          onApplied({ ...observation }, { sessionNamespace, projectPath: session.project?.path, waiting: request?.waiting,
            requestSequence: event.nativeRequestId ? request?.sequence : undefined });
        }
      }
    } else if (!scope.lastObservation && !scope.requests.size && !scope.prompt && scope !== session.current) {
      // An exact redelivery referencing a previously unknown turn creates no history.
      session.scopes.delete(scopeKey);
    }
    return {
      disposition, session: structuredClone(summary(session, Date.parse(event.receivedAt), staleAfterMs)),
    };
  }

  function row(session, now, desktop) {
    const view = summary(session, now, staleAfterMs);
    if (desktop) {
      if (session.project?.path) view.projectPath = session.project.path;
      view.latestActivity = session.recentActivity[0];
    }
    return view;
  }

  function detail(session, now, desktop) {
    const turns = [];
    const requests = [];
    const unassigned = [];
    for (const scope of session.scopes.values()) {
      for (const request of scope.requests.values()) requests.push(request);
      if (!scope.lastObservation) continue;
      const entry = {
        nativeTurnId: scope.nativeTurnId, agentId: scope.agentId, execution: scope.execution,
        ...scopeAttention(scope, scope.lastObservation), lastObservation: scope.lastObservation,
      };
      if (scope.nativeTurnId) turns.push(entry);
      else unassigned.push(entry);
    }
    const view = { ...row(session, now, desktop), turns, unassigned, requests };
    if (desktop) view.recentActivity = session.recentActivity;
    return structuredClone(view);
  }

  function snapshot({ now = Date.now(), desktop = false } = {}) {
    expire(now);
    return [...sessions.values()].map(session => detail(session, now, desktop));
  }

  function listSessions({ now = Date.now() } = {}) {
    expire(now);
    return { sessions: [...sessions.values()].map(session => structuredClone(row(session, now, true))), sessionTrackingLimited };
  }

  function sessionDetail({ toolId, sessionNamespace, nativeSessionId }, { now = Date.now() } = {}) {
    expire(now);
    const session = sessions.get(JSON.stringify([toolId, sessionNamespace, nativeSessionId]));
    return session ? detail(session, now, true) : null;
  }

  // Counts for local retention measurements. This API is not sent over IPC.
  function retentionStats() {
    const counts = { sessions: sessions.size, toolHistories: toolHistories.size, scopes: 0, requests: 0, dedupKeys: 0, resolutionMarkers: 0 };
    for (const session of sessions.values()) {
      counts.scopes += session.scopes.size;
      counts.requests += session.requestCount;
      counts.dedupKeys += session.seen.size;
      counts.resolutionMarkers += session.resolutionMarkers.size;
    }
    return counts;
  }
  return { apply, snapshot, listSessions, sessionDetail, retentionStats };
}
