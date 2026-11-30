const categories = new Map([
  ['stop-signal', 'stop'], ['approval-signal', 'approval'], ['input-signal', 'input'],
  ['approval-request', 'approval'], ['input-request', 'input'],
]);

export function notificationType(kind) {
  return categories.get(kind);
}

function label(value, maxLength) {
  return (value ?? '').replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0, maxLength);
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
    const type = notificationType(event.kind);
    if (!type || !settings || settings.paused || !settings[type]) return null;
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
    const id = label(nativeSessionId, 256);
    const shortId = id.length > 16 ? id.slice(0, 6) + '…' + id.slice(-6) : id;
    const project = label(event.projectName, 64);
    const session = project ? project + ' · ' + shortId : shortId;
    const title = [event.evidence === 'synthetic' ? 'Amatta (합성)' : 'Amatta', label(event.displayName || toolId, 48), session].join(' · ');
    let body = '응답 종료 신호를 받았습니다. 현재 진행 여부는 미확인입니다.';
    if (event.kind === 'approval-signal') body = '승인 요청이 발생했습니다. 현재 대기 및 해소 여부는 미확인입니다.';
    if (event.kind === 'input-signal') body = '입력 요청이 발생했습니다. 현재 대기 및 해소 여부는 미확인입니다.';
    if (event.kind === 'approval-request') body = '승인 대기가 확인됐습니다. 해당 터미널에서 요청을 확인하세요.';
    if (event.kind === 'input-request') body = '입력 대기가 확인됐습니다. 해당 터미널에서 질문을 확인하세요.';
    if (settings.details) {
      const detail = [];
      if (event.toolName) detail.push('도구 ' + label(event.toolName, 64));
      if (event.nativeTurnId) detail.push('턴 ' + label(event.nativeTurnId, 16));
      if (detail.length) body += '\n' + detail.join(' · ');
    }
    return { title, body, type, sequence: event.sequence, identity: { toolId, sessionNamespace, nativeSessionId } };
  };
}
