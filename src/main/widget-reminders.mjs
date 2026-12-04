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

  function record(notice, sourceRun, showInWidget = true) {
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
    session.notices.set(notice.type, { type: notice.type, id: ++nextId, sequence: notice.sequence, showInWidget });
    return true;
  }

  function active() {
    let newestRequest;
    let newestStop;
    for (const { identity, notices } of sessions.values()) {
      for (const { type, id, showInWidget } of notices.values()) {
        if (!showInWidget) continue;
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

  function dismissWidgetReaction(identity, type, id) {
    const notice = sessions.get(sessionKey(identity))?.notices.get(type);
    if (notice?.id === id) notice.showInWidget = false;
  }

  function filter(settings) {
    let changed = false;
    for (const session of sessions.values()) {
      for (const notice of session.notices.values()) {
        if (notice.showInWidget && (!settings || settings.paused || !settings[notice.type])) {
          notice.showInWidget = false;
          changed = true;
        }
      }
    }
    return changed;
  }

  function dashboardState(state) {
    if (state.connection !== 'connected' || state.runId !== runId || !sessions.size) return state;
    return { ...state, sessions: state.sessions.map(session => sessions.has(sessionKey(session))
      ? { ...session, hasUnreadNotification: true } : session) };
  }

  return { record, active, receipts, acknowledge, filter, clear, dashboardState, dismissWidgetReaction };
}

export function observedPetPose(summary, type, target) {
  if (!summary.connected) return 'error';
  if (type === 'approval') {
    return summary.olderApprovals?.some(id => target && sameSession(id, target)) ? 'sulking' : 'approval';
  }
  if (type === 'input' || type === 'stop') return type;
  if (summary.workingCount > 0) return summary.longWorking ? 'sleepy' : 'working';
  return 'idle';
}

export function widgetWithReminder(summary, appearance, reminders) {
  const active = appearance.mode === 'character' ? reminders.active() : null;
  const { longWorking, olderApprovals, targetRequestType, ...counts } = summary;
  const target = active?.identity ?? summary.target;
  const pose = observedPetPose(summary, active?.noticeType ?? targetRequestType, target);
  return { ...counts, appearance, target, pose,
    reaction: active?.reaction ?? null, noticeType: active?.noticeType ?? null };
}

function noticeNoLongerCurrent(session, receipt) {
  if (!session.lastObservation || session.lastObservation.sequence <= receipt.sequence) return false;
  if (receipt.type === 'stop') {
    return session.execution === 'working' || session.attention === 'approval' || session.attention === 'input';
  }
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
    if (!session || state.runId !== receipt.runId) {
      reminders.acknowledge(receipt.identity, [receipt.id]);
    } else if (noticeNoLongerCurrent(session, receipt)) {
      reminders.dismissWidgetReaction(receipt.identity, receipt.type, receipt.id);
    }
  }
}
