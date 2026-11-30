import { isSessionIdentity } from './desktop-native.mjs';

function sessionKey({ toolId, sessionNamespace, nativeSessionId }) {
  return JSON.stringify([toolId, sessionNamespace, nativeSessionId]);
}

// Keep one pending notice per session and category. An acknowledgment names the
// exact notices the dashboard rendered, so a newer one of the same type survives.
export function createWidgetReminders() {
  const sessions = new Map();
  let runId;
  let lastSequence = 0;
  let nextId = 0;

  function clear() {
    const changed = sessions.size > 0;
    sessions.clear();
    return changed;
  }

  function record(notice, sourceRun) {
    if (sourceRun !== runId) {
      clear();
      runId = sourceRun;
      lastSequence = 0;
    }
    if (notice.sequence <= lastSequence) return false;
    lastSequence = notice.sequence;
    const key = sessionKey(notice.identity);
    let session = sessions.get(key);
    if (!session) {
      session = { identity: notice.identity, notices: new Map() };
      sessions.set(key, session);
    }
    session.notices.set(notice.type, { type: notice.type, id: ++nextId, sequence: notice.sequence });
    return true;
  }

  function active() {
    let newestRequest;
    let newestStop;
    for (const { identity, notices } of sessions.values()) {
      for (const { type, id } of notices.values()) {
        if (type === 'stop') {
          if (!newestStop || id > newestStop.id) newestStop = { id, identity };
        } else if (!newestRequest || id > newestRequest.id) {
          newestRequest = { id, identity };
        }
      }
    }
    if (newestRequest) return { identity: newestRequest.identity, reaction: 'request' };
    return newestStop ? { identity: newestStop.identity, reaction: 'stop' } : null;
  }

  function receipts() {
    const result = [];
    for (const { identity, notices } of sessions.values()) {
      for (const { id, sequence } of notices.values()) result.push({ identity, id, sequence, runId });
    }
    return result;
  }

  function acknowledge(identity, ids) {
    if (!isSessionIdentity(identity) || !Array.isArray(ids) || ids.length < 1 || ids.length > 3 ||
        ![...ids].every(id => Number.isSafeInteger(id) && id > 0)) return false;
    const key = sessionKey(identity);
    const session = sessions.get(key);
    if (!session) return false;
    const previousSize = session.notices.size;
    for (const [type, notice] of session.notices) {
      if (ids.includes(notice.id)) session.notices.delete(type);
    }
    if (!session.notices.size) sessions.delete(key);
    return session.notices.size !== previousSize;
  }

  function filter(settings) {
    if (!settings || settings.paused) return clear();
    let changed = false;
    for (const [key, session] of sessions) {
      for (const type of session.notices.keys()) {
        if (!settings[type]) {
          session.notices.delete(type);
          changed = true;
        }
      }
      if (!session.notices.size) sessions.delete(key);
    }
    return changed;
  }

  return { record, active, receipts, acknowledge, filter, clear };
}

export function widgetWithReminder(summary, appearance, reminders) {
  const active = appearance.mode === 'character' ? reminders.active() : null;
  return { ...summary, appearance, target: active?.identity ?? summary.target, reaction: active?.reaction ?? null };
}

export function applyWidgetReceipts(state, captured, reminders) {
  if (state.connection !== 'connected' || !captured.length) return state;
  const sessions = new Map(state.sessions.map(session => [sessionKey(session), session]));
  for (const { identity, id, sequence, runId } of captured) {
    const key = sessionKey(identity);
    const session = sessions.get(key);
    if (!session || (state.runId !== undefined && state.runId !== runId)) {
      reminders.acknowledge(identity, [id]);
      continue;
    }
    if (session.lastObservation?.sequence >= sequence || session.recentActivity?.some(item => item.sequence >= sequence)) {
      sessions.set(key, { ...session, widgetReminderIds: [...(session.widgetReminderIds ?? []), id] });
    }
  }
  return { ...state, sessions: [...sessions.values()] };
}
