import { isSessionIdentity } from './desktop-native.mjs';
import { sameSession } from '../domain/observation.mjs';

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
      // A legacy collector may keep streaming while its list cannot be read.
      // Bound pending UI notices even when the normal snapshot cleanup stalls.
      if (sessions.size >= 128) sessions.delete(sessions.keys().next().value);
      session = { identity: notice.identity, notices: new Map() };
      sessions.set(key, session);
    } else {
      sessions.delete(key);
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
          if (!newestStop || id > newestStop.id) newestStop = { id, identity, type };
        } else if (!newestRequest || id > newestRequest.id) {
          newestRequest = { id, identity, type };
        }
      }
    }
    const chosen = newestRequest ?? newestStop;
    return chosen ? { identity: chosen.identity, reaction: chosen.type === 'stop' ? 'stop' : 'request', noticeType: chosen.type } : null;
  }

  function receipts() {
    const result = [];
    for (const { identity, notices } of sessions.values()) {
      for (const { id, type, sequence } of notices.values()) result.push({ identity, id, type, sequence, runId });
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
  const { longWorking, olderApprovals = [], targetRequestType, ...counts } = summary;
  const target = active?.identity ?? summary.target;
  const type = active?.noticeType ?? targetRequestType;
  let pose = 'idle';
  if (!summary.connected) pose = 'error';
  else if (type === 'approval') pose = olderApprovals.some(id => target && sameSession(id, target)) ? 'sulking' : 'approval';
  else if (type === 'input') pose = 'input';
  else if (type === 'stop') pose = 'stop';
  else if (summary.workingCount > 0) pose = longWorking ? 'sleepy' : 'working';
  return { ...counts, appearance, target, pose,
    reaction: active?.reaction ?? null, noticeType: active?.noticeType ?? null };
}

function requestNoLongerCurrent(session, receipt) {
  if (receipt.type === 'stop' || !session.lastObservation ||
      session.lastObservation.sequence <= receipt.sequence) return false;
  if (session.attention === receipt.type) return false;
  // A confirmed approval takes precedence over input in the session summary.
  // It cannot tell us whether an input request is still waiting as well.
  return !(receipt.type === 'input' && session.attention === 'approval' && session.waiting === 'confirmed');
}

export function pruneWidgetReminders(state, captured, reminders) {
  if (state.connection !== 'connected' || !captured.length) return;
  const sessions = new Map(state.sessions.map(session => [sessionKey(session), session]));
  for (const receipt of captured) {
    const session = sessions.get(sessionKey(receipt.identity));
    if (!session || state.runId !== receipt.runId || requestNoLongerCurrent(session, receipt)) {
      reminders.acknowledge(receipt.identity, [receipt.id]);
    }
  }
}
