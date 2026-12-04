import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { Duplex } from 'node:stream';
import WebSocket from 'ws';
import { isSessionIdPart } from '../../domain/observation.mjs';

const adapterVersion = '0.1.0';

// One tracker per uninterrupted App Server connection. Status notifications are
// thread-wide and carry no turn or request ID of their own.
export function trackCodexApprovalActivity(store, onResumed) {
  const waiting = new Map();
  return ({ threadId, status }, emittedAtMs) => {
    if (!isSessionIdPart(threadId)) return;
    const flags = status?.type === 'active' && Array.isArray(status.activeFlags) ? status.activeFlags : null;
    const previous = waiting.get(threadId);
    waiting.delete(threadId);
    const hasApproval = flags?.includes('waitingOnApproval');
    if (!hasApproval && (!previous || flags?.length !== 0)) return;

    const identity = { toolId: 'codex', sessionNamespace: 'hook', nativeSessionId: threadId };
    const last = store.sessionDetail(identity)?.lastObservation;
    if (last?.kind !== 'approval-signal' || last.channel !== 'hook' || !last.nativeTurnId) return;
    if (emittedAtMs != null && (!Number.isSafeInteger(emittedAtMs) ||
        !Number.isFinite(new Date(emittedAtMs).getTime()) ||
        emittedAtMs < Date.parse(last.forwardedAt ?? last.receivedAt))) return;
    if (hasApproval) {
      waiting.set(threadId, last.sequence);
    } else if (previous === last.sequence) {
      onResumed({ ...identity, channel: 'app-server', adapterVersion, nativeTurnId: last.nativeTurnId,
        kind: 'work-resumed', sourceEvent: 'thread/status/changed',
        ...(emittedAtMs != null && { sourceAt: new Date(emittedAtMs).toISOString() }) });
    }
  };
}

// The Codex proxy carries the WebSocket handshake over the existing private
// Windows control socket. No TCP listener or thread subscription is needed.
export function watchCodexApprovalActivity(store, onResumed) {
  const defaultHome = join(homedir(), '.codex');
  const codexHome = process.env.CODEX_HOME || defaultHome;
  if (!isAbsolute(codexHome)) return;
  const binaries = [join(defaultHome, 'packages', 'app-server-daemon', 'current', 'bin', 'codex.exe')];
  if (isAbsolute(process.env.APPDATA || '')) binaries.push(join(process.env.APPDATA, 'npm', 'codex.exe'));
  const control = join(codexHome, 'app-server-control');
  let retry;
  let disconnect;
  let stopped = false;
  function reconnect() {
    if (!stopped) retry = setTimeout(connect, 5000).unref();
  }
  function connect() {
    const binary = binaries.find(path => existsSync(path));
    try {
      // Node cannot stat Windows AF_UNIX sockets, but can list their names.
      if (!binary || !readdirSync(control).includes('app-server-control.sock')) return reconnect();
    } catch { return reconnect(); }
    const child = spawn(binary, ['app-server', 'proxy'], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    const pipe = Duplex.from({ readable: child.stdout, writable: child.stdin });
    child.on('error', error => pipe.destroy(error));
    const socket = new WebSocket('ws://localhost/', { createConnection: () => pipe, handshakeTimeout: 3000,
      maxPayload: 1024 * 1024, perMessageDeflate: false });
    disconnect = () => { socket.terminate(); child.kill(); };
    const track = trackCodexApprovalActivity(store, onResumed);
    let ready = false;
    let awaitingPong = false;
    const timeout = setTimeout(() => socket.terminate(), 5000);
    // The byte proxy can keep stdin open after the daemon has disconnected.
    const heartbeat = setInterval(() => {
      if (!ready || socket.readyState !== WebSocket.OPEN) return;
      if (awaitingPong) return socket.terminate();
      awaitingPong = true;
      socket.ping();
    }, 15000).unref();
    socket.on('pong', () => { awaitingPong = false; });
    socket.on('open', () => socket.send(JSON.stringify({ method: 'initialize', id: 1,
      params: { clientInfo: { name: 'amatta-approval-observer', version: adapterVersion } } })));
    socket.on('message', (data, binaryFrame) => {
      if (binaryFrame || stopped) return;
      let message;
      try { message = JSON.parse(data.toString()); } catch { return; }
      if (!ready && message?.id === 1 && message.result) {
        socket.send(JSON.stringify({ method: 'initialized' }));
        clearTimeout(timeout);
        ready = true;
      } else if (ready && message?.method === 'thread/status/changed' && message.params && message.id === undefined) {
        track(message.params, message.emittedAtMs);
      }
    });
    socket.on('error', () => socket.terminate());
    socket.once('close', () => {
      clearTimeout(timeout);
      clearInterval(heartbeat);
      child.kill();
      disconnect = undefined;
      reconnect();
    });
  }
  connect();
  return () => {
    stopped = true;
    clearTimeout(retry);
    disconnect?.();
  };
}
