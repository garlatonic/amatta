// Each store belongs to one collector run. A snapshot is a read-only copy for callers.
const requestKinds = new Map([
  ['approval-signal', 'approval'],
  ['approval-request', 'approval'],
  ['input-request', 'input'],
]);
const lifecycleKinds = new Set(['session-start', 'session-end']);
const recentActivityLimit = 30;

function orderTime(event) {
  return Date.parse(event.sourceAt ?? event.forwardedAt ?? event.receivedAt);
}

function makeScope({ nativeTurnId, agentId }) {
  return {
    nativeTurnId, agentId, lastObservation: null, execution: 'unknown', retired: false,
    requests: new Map(), resolutions: new Set(), prompt: null,
    confirmed: { approval: 0, input: 0 },
  };
}

function scopeFor(session, event) {
  const key = JSON.stringify([event.agentId, event.nativeTurnId]);
  if (!session.scopes.has(key)) session.scopes.set(key, makeScope(event));
  return session.scopes.get(key);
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

function isDuplicate(session, scope, event) {
  const keys = duplicateKeys(event);
  const known = keys.some(key => session.seen.has(key));
  for (const key of keys) session.seen.add(key);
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

function updateResolution(scope, request, candidates = 0) {
  if (request.waiting === 'confirmed') scope.confirmed[request.type]--;
  if (scope.resolutions.has(request.nativeRequestId) || candidates === 1) {
    request.waiting = 'no';
    request.resolution = 'resolved';
  } else {
    // With multiple candidates, the resolution could belong to any of them.
    request.waiting = request.waitingObservedAt && candidates === 0 ? 'confirmed' : 'unknown';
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
      session.unscopedResolutions.add(idKey);
      for (const match of matches) {
        updateResolution(match, match.requests.get(nativeRequestId), matches.size);
      }
      if (matches.size === 1) return matches.values().next().value;
    } else {
      scope.resolutions.add(nativeRequestId);
      const request = scope.requests.get(nativeRequestId);
      if (request) updateResolution(scope, request);
    }
    return scope;
  }
  // Sequences are collector-local numbers. Native IDs are strings from the source.
  const key = nativeRequestId ?? event.sequence;
  const request = scope.requests.get(key) ?? {
    sequence: event.sequence, type, nativeTurnId: scope.nativeTurnId, nativeRequestId,
    agentId: scope.agentId, receivedAt: event.receivedAt, waiting: 'unknown', resolution: 'unknown',
  };
  if (kind !== 'approval-signal') request.waitingObservedAt = event.receivedAt;
  scope.requests.set(key, request);
  if (nativeRequestId) {
    matches.add(scope);
    session.requestScopes.set(idKey, matches);
    // Late delivery can supply a previously missing request or reveal that an
    // unscoped resolution was ambiguous. Exact turn-scoped resolutions survive.
    if (session.unscopedResolutions.has(idKey)) {
      for (const match of matches) {
        updateResolution(match, match.requests.get(nativeRequestId), matches.size);
      }
    } else {
      updateResolution(scope, request);
    }
  }
  return scope;
}

function executionAfter(event, execution) {
  switch (event.kind) {
    case 'prompt-submit':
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
    execution: session.execution, ...scopeAttention(session.current, last),
    freshness, lastObservedAt, lastReceivedAt: session.lastReceivedAt, lastObservation: last,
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

  /**
   * @param {import('./observation.mjs').Observation} event
   * @param {{projectPath?: string, onApplied?: Function}} options Display metadata and an optional live observer.
   */
  function apply(event, { projectPath, onApplied } = {}) {
    if ((event.kind === 'approval-request' || event.kind === 'input-request' || event.kind === 'request-resolved')
        && !event.nativeRequestId) throw new TypeError('Explicit request evidence requires nativeRequestId');
    const sessionNamespace = event.sessionNamespace ?? event.channel;
    const key = JSON.stringify([event.toolId, sessionNamespace, event.nativeSessionId]);
    if (!sessions.has(key)) {
      sessions.set(key, {
        toolId: event.toolId, sessionNamespace, nativeSessionId: event.nativeSessionId,
        channels: new Set(), scopes: new Map(), seen: new Set(),
        requestScopes: new Map(), unscopedResolutions: new Set(),
        current: null, execution: 'unknown', lastObservation: null, lastReceivedAt: null, recentActivity: [],
      });
    }
    const session = sessions.get(key);
    session.channels.add(event.channel);
    let scope = scopeFor(session, event);
    let disposition = 'duplicate';
    if (!isDuplicate(session, scope, event)) {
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
      }
      session.recentActivity.unshift({ ...observation, disposition });
      if (session.recentActivity.length > recentActivityLimit) session.recentActivity.pop();
      // A delayed resume or initial prompt can select existing evidence. Only
      // publish when this receipt itself became the current parent's evidence.
      if (onApplied && disposition === 'applied' && !event.agentId && session.lastObservation === observation) {
        const request = scope.requests.get(event.nativeRequestId ?? observation.sequence);
        onApplied({ ...observation }, { sessionNamespace, projectPath: session.project?.path, waiting: request?.waiting });
      }
    }
    return {
      disposition, session: structuredClone(summary(session, Date.parse(event.receivedAt), staleAfterMs)),
    };
  }

  function snapshot({ now = Date.now(), desktop = false } = {}) {
    return [...sessions.values()].map(session => {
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
      const view = { ...summary(session, now, staleAfterMs), turns, unassigned, requests };
      if (desktop) {
        if (session.project?.path) view.projectPath = session.project.path;
        view.recentActivity = session.recentActivity;
      }
      return structuredClone(view);
    });
  }
  return { apply, snapshot };
}
