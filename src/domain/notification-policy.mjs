const notifications = new Map([
  ['stop-signal', { type: 'stop', text: '응답 종료 신호' }],
  ['approval-signal', { type: 'approval', text: '승인 요청' }],
  ['input-signal', { type: 'input', text: '입력 요청' }],
  ['approval-request', { type: 'approval', text: '승인 대기' }],
  ['input-request', { type: 'input', text: '입력 대기' }],
]);

export function notificationType(kind) {
  return notifications.get(kind)?.type;
}

function label(value, maxLength) {
  const characters = [...(value ?? '').replace(/\s+/gu, ' ').replace(/[\p{Cc}\p{Cf}]/gu, '').trim()];
  return characters.length > maxLength ? characters.slice(0, maxLength - 1).join('') + '…' : characters.join('');
}

// The collector sends only new, applied parent observations. Its receipt
// sequence is monotonic within one run, including across client reconnects.
export function createNotificationPolicy() {
  let runId;
  let lastSequence = 0;
  const notifiedRequests = new Map();
  let forgottenThrough = 0;
  return function decide(event, settings) {
    if (event.runId !== runId) {
      runId = event.runId;
      lastSequence = 0;
      forgottenThrough = 0;
      notifiedRequests.clear();
    }
    if (event.sequence <= lastSequence) return null;
    lastSequence = event.sequence;
    const notification = notifications.get(event.kind);
    if (!notification || !settings || settings.paused || !settings[notification.type]) return null;
    const { type, text } = notification;
    const explicitRequest = event.kind === 'approval-request' || event.kind === 'input-request';
    if (explicitRequest && (!event.nativeRequestId || event.waiting !== 'confirmed')) return null;
    if (event.waiting === 'no') return null;

    const { toolId, sessionNamespace, nativeSessionId } = event;
    // An approval signal and subsequent confirmation can describe one native
    // request. Anonymous signals have no such correlation, even in one turn.
    if (event.nativeRequestId && type !== 'stop') {
      const key = JSON.stringify([toolId, sessionNamespace, nativeSessionId, event.nativeTurnId, type, event.nativeRequestId]);
      if (notifiedRequests.has(key)) return null;
      // A confirmation can arrive long after the first signal. After eviction,
      // only a request first observed beyond this boundary is known to be new.
      if (forgottenThrough && (event.requestSequence ?? 0) <= forgottenThrough) return null;
      notifiedRequests.set(key, event.sequence);
      if (notifiedRequests.size > 1024) {
        const [oldestKey, sequence] = notifiedRequests.entries().next().value;
        forgottenThrough = sequence;
        notifiedRequests.delete(oldestKey);
      }
    }
    const source = label(event.projectName, 32) || label(event.displayName, 32) || label(toolId, 32);
    const parts = [source, text];
    if (event.evidence === 'synthetic') parts.unshift('합성');
    if (settings.details) {
      const tool = label(event.toolName, 32);
      const turn = label(event.nativeTurnId, 16);
      if (tool) parts.push('도구 ' + tool);
      if (turn) parts.push('턴 ' + turn);
    }
    return {
      title: 'Amatta', body: parts.filter(Boolean).join(' · '), type, sequence: event.sequence,
      identity: { toolId, sessionNamespace, nativeSessionId },
    };
  };
}
