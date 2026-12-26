/**
 * 豆包 ASR 开发态 WebSocket 中继（照搬上游 server/doubao-asr-middleware.ts）。
 * Dev 与 preview 与生产共用同一份 relay 逻辑（worker/index.js），音频只在内存里过一遍。
 *
 * 与上游唯一差异：本地未装 `ws` 包，故用动态 import + 缺失时优雅跳过，
 * 不阻塞 vite 启动；此时 dev 环境请用公共 worker 地址（设置 → 网络代理 Worker）。
 */
// 用 any 兼容 Vite 的 HttpServer（含 http2 secure 变体）与 node:http Server
export function installDoubaoAsrRelay(server: any) {
  let WebSocket: any, WebSocketServer: any;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('ws');
    WebSocket = mod;
    WebSocketServer = mod.WebSocketServer;
  } catch {
    console.warn('[豆包 ASR] 未安装 ws 包，开发态中继跳过；生产走 Cloudflare Worker 不受影响。');
    return;
  }
  // Shared standalone Worker runtime is JavaScript.
  const { attachDoubaoAsrRelay } = require('../worker/index.js');

  const wss = new WebSocketServer({ noServer: true, maxPayload: 128 * 1024 });
  server.on('upgrade', (request: any, socket: any, head: any) => {
    const url = new URL(request.url || '/', 'http://localhost');
    if (url.pathname !== '/doubao/asr') return;
    // A localhost relay is accessible only from the app served by this listener.
    let allowed = false;
    try { allowed = new URL(request.headers.origin || '').host === request.headers.host; } catch {}
    if (!allowed || url.search) { socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return; }
    wss.handleUpgrade(request, socket, head, (client: any) => {
      client.binaryType = 'arraybuffer';
      attachDoubaoAsrRelay(client, (headers: Record<string, string>, signal: AbortSignal) => new Promise((resolve, reject) => {
        const upstream = new WebSocket('wss://openspeech.bytedance.com/api/v3/sauc/bigmodel_async', {
          headers, handshakeTimeout: 12_000, maxPayload: 1024 * 1024, followRedirects: false,
        });
        upstream.binaryType = 'arraybuffer';
        const abort = () => { upstream.terminate(); reject(new Error('ASR connection cancelled')); };
        signal.addEventListener('abort', abort, { once: true });
        upstream.once('open', () => { signal.removeEventListener('abort', abort); resolve(upstream); });
        upstream.once('close', () => signal.removeEventListener('abort', abort));
        upstream.on('error', () => reject(new Error('ASR connection failed')));
        upstream.once('unexpected-response', (_req: any, response: any) => {
          response.resume(); reject(Object.assign(new Error('ASR handshake rejected'), { status: response.statusCode })); upstream.terminate();
        });
        if (signal.aborted) abort();
      }));
    });
  });
  server.once('close', () => { for (const client of wss.clients) client.terminate(); wss.close(); });
}
