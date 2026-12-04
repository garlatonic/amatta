/**
 * An adapter emits one fact. Only kinds with explicit request evidence can
 * confirm a wait or resolution. They require a nativeRequestId. A stop signal
 * carries no completion or success verdict.
 *
 * @typedef {'session-start'|'session-end'|'prompt-submit'|'work-resumed'|'tool-start'|'tool-finish'|
 *   'stop-signal'|'interrupt'|'approval-signal'|'approval-request'|'input-signal'|'input-request'|
 *   'request-resolved'} ObservationKind
 *
 * @typedef {object} Observation
 * @property {string} toolId
 * @property {string} channel
 * @property {string} nativeSessionId
 * @property {string} [sessionNamespace] Shared across channels only for verified ID correspondence.
 * @property {string} [nativeTurnId]
 * @property {string} [nativeRequestId]
 * @property {string} [nativeEventId] Stable source event identity within the verified session.
 * @property {string} [agentId] Present for an observation attributed to a child.
 * @property {string} sourceEvent Original event name, for diagnostics.
 * @property {ObservationKind} kind
 * @property {string} [adapterVersion]
 * @property {string} [projectRef] Collector-local pseudonym for the project path.
 * @property {string} [toolName]
 * @property {string} [toolUseId] A tool invocation identifier.
 * @property {string} [startSource]
 * @property {boolean} [stopHookActive]
 * @property {string} [sourceAt] Source-provided occurrence time, when available.
 * @property {string} [forwardedAt] Local time the forwarder began observing this delivery.
 * @property {string} [deliveryId] Internal transport identity, stable across exact retransmissions.
 * @property {string} receivedAt Collector receipt time. All timestamps are ISO UTC.
 * @property {'live'|'synthetic'} [evidence] Operator-selected collection mode.
 */
// Codex validates identifiers in Unicode code points. The HTTP query must also
// be able to round-trip each part through URLSearchParams without replacement.
export function isSessionIdPart(part) {
  return typeof part === 'string' && part.length > 0 && part.length <= 512 &&
    part.isWellFormed() && (part.length <= 256 || [...part].length <= 256);
}

export function isSessionIdentity(value) {
  const keys = ['toolId', 'sessionNamespace', 'nativeSessionId'];
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every(key => Object.hasOwn(value, key) && isSessionIdPart(value[key]));
}

export function sameSession(left, right) {
  return left.toolId === right.toolId && left.sessionNamespace === right.sessionNamespace &&
    left.nativeSessionId === right.nativeSessionId;
}
