import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { request } from 'node:http';
import { isAbsolute } from 'node:path';

async function readJson(stream, limit) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of stream) {
    bytes += chunk.length;
    if (bytes > limit) return null;
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, ''));
}

async function forward(toolId, selectHookFields, forwardedAt) {
  const connectionFile = process.argv[2] ?? process.env.AMATTA_CONNECTION_FILE;
  if (!connectionFile || !isAbsolute(connectionFile)) return;

  const connection = await readJson(createReadStream(connectionFile), 4096);
  if (!connection || !Number.isInteger(connection.port) || connection.port < 1 ||
      connection.port > 65535 || typeof connection.token !== 'string' ||
      !/^[a-f0-9]{64}$/.test(connection.token)) return;

  // Long tool outputs and transcripts may be present on stdin. Keep only selected metadata.
  const payload = selectHookFields(await readJson(process.stdin, 4 * 1024 * 1024));
  if (!payload) return;

  const body = Buffer.from(JSON.stringify({
    toolId, channel: 'hook', deliveryId: randomUUID(), forwardedAt, payload,
  }));
  await new Promise((resolve, reject) => {
    const outbound = request({
      hostname: '127.0.0.1',
      port: connection.port,
      path: '/events',
      method: 'POST',
      agent: false,
      headers: {
        authorization: 'Bearer ' + connection.token,
        'content-type': 'application/json',
        'content-length': body.length,
      },
    }, response => {
      // The collector acknowledges a receipt. Its response body is never hook output.
      response.destroy();
      resolve();
    });
    outbound.on('error', reject);
    outbound.end(body);
  });
}

export async function runHookForwarder(toolId, selectHookFields) {
  // Local ordering starts before stdin, connection discovery or network I/O.
  const forwardedAt = new Date().toISOString();
  const deadline = setTimeout(() => process.exit(0), 750);
  try {
    await forward(toolId, selectHookFields, forwardedAt);
  } catch {
    // Hooks observe only. Errors return with exit code zero and empty output.
  } finally {
    clearTimeout(deadline);
  }
}
