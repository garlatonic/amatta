// Disposable stdio server for a real Claude Code elicitation check. The "choose"
// tool and /amatta:choose prompt trigger the same form. Only the action is used.
import { createInterface } from 'node:readline';

const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
let supportsForm = false;
let nextId = 0;
let pending;
const name = 'choose';
const description = 'Ask the user to choose a sample color to verify the Amatta input notification.';

function send(message) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
}

function error(id, code, message) {
  send({ id, error: { code, message } });
}

function ask(id, method) {
  if (!supportsForm) return error(id, -32602, 'Client did not advertise form elicitation.');
  if (pending) return error(id, -32602, 'A sample form is already open.');
  pending = { id, method, formId: 'sample-' + ++nextId };
  send({ id: pending.formId, method: 'elicitation/create', params: {
    message: 'Amatta 검증용 색상 하나를 선택하세요.',
    requestedSchema: { type: 'object', properties: {
      color: { type: 'string', title: '색상', enum: ['blue', 'green'] },
    }, required: ['color'] },
  } });
}

function receive(message) {
  if (message?.jsonrpc !== '2.0') return;
  const { id, method, params } = message;
  if (!method && pending && pending.formId === id) {
    const call = pending;
    pending = undefined;
    const action = message.result?.action;
    if (!['accept', 'decline', 'cancel'].includes(action)) return error(call.id, -32603, 'Form did not return an action.');
    const content = { type: 'text', text: 'Amatta sample form action: ' + action };
    const result = call.method === 'tools/call' ? { content: [content] } : { messages: [{ role: 'user', content }] };
    return send({ id: call.id, result });
  }
  if (method === 'notifications/cancelled' && pending && params?.requestId === pending.id) {
    send({ method: 'notifications/cancelled', params: { requestId: pending.formId } });
    pending = undefined;
    return;
  }
  if (id === undefined || !method) return;
  switch (method) {
    case 'initialize': {
      const elicitation = params?.capabilities?.elicitation;
      supportsForm = Boolean(elicitation && (Object.hasOwn(elicitation, 'form') || !Object.keys(elicitation).length));
      const protocolVersion = params?.protocolVersion === '2025-06-18' ? '2025-06-18' : '2025-11-25';
      return send({ id, result: { protocolVersion, capabilities: { tools: {}, prompts: {} },
        serverInfo: { name: 'amatta-probe', version: '1.0.0' } } });
    }
    case 'ping': return send({ id, result: {} });
    case 'tools/list':
      return send({ id, result: { tools: [{ name, description, inputSchema: { type: 'object', properties: {} },
        _meta: { 'anthropic/requiresUserInteraction': true } }] } });
    case 'prompts/list': return send({ id, result: { prompts: [{ name, description }] } });
    case 'tools/call':
    case 'prompts/get':
      return params?.name === name ? ask(id, method) : error(id, -32602, 'Unknown probe name.');
    default: return error(id, -32601, 'Method not found.');
  }
}

for await (const line of lines) {
  let message;
  try { message = JSON.parse(line); } catch { error(null, -32700, 'Parse error.'); continue; }
  receive(message);
}
