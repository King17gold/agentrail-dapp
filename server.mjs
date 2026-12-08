import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const port = Number(process.env.PORT || 4173);
if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid port.');
const supabaseUrl = 'https://onhpvbvzckkddgknjywj.supabase.co';
const supabaseKey = 'sb_publishable_PTjxfJPZL_WVG6QGNBG1yw_jxpQUDjn';
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const staticFiles = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/manifest.webmanifest', ['manifest.webmanifest', 'application/manifest+json; charset=utf-8']],
  ['/sw.js', ['sw.js', 'text/javascript; charset=utf-8']],
  ...['apple-touch', 'icon-192', 'icon-512'].map(name => ['/icons/' + name + '.png', ['icons/' + name + '.png', 'image/png']]),
  ...['app', 'evm', 'views', 'visuals', 'mobile', 'checkout', 'pilot', 'live-pilot', 'keccak'].map(name => ['/' + name + '.mjs', [name + '.mjs', 'text/javascript; charset=utf-8']])
]);

const server = createServer(async (request, response) => {
  const path = request.url?.split('?')[0];
  const entry = staticFiles.get(path);
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('Content-Security-Policy', [
    "default-src 'self'", "frame-ancestors 'none'", "base-uri 'none'", "form-action 'none'",
    "connect-src 'self' https://bsc-dataseed.bnbchain.org https://onhpvbvzckkddgknjywj.supabase.co",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com", "img-src 'self' data:"
  ].join('; '));
  const requestId = path?.match(/^\/api\/requests\/([0-9a-f-]+)$/i)?.[1];
  const payId = path?.match(/^\/api\/pay\/([0-9a-f-]+)$/i)?.[1];
  if (request.method === 'GET' && payId && uuidPattern.test(payId)) {
    try {
      const upstream = await fetch(supabaseUrl + '/functions/v1/payment-requests', {
        method: 'POST', headers: { 'content-type': 'application/json', apikey: supabaseKey },
        body: JSON.stringify({ action: 'x402', id: payId, paymentSignature: request.headers['payment-signature'] || '',
          resourceUrl: `${request.headers['x-forwarded-proto'] || 'https'}://${request.headers.host}${path}` }),
        signal: AbortSignal.timeout(180_000)
      });
      const body = Buffer.from(await upstream.arrayBuffer());
      for (const name of ['content-type', 'payment-required', 'payment-response', 'retry-after']) {
        const value = upstream.headers.get(name);
        if (value) response.setHeader(name, value);
      }
      response.writeHead(upstream.status).end(body);
    } catch {
      response.writeHead(503, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify({ error: 'Payment service unavailable.' }));
    }
    return;
  }
  if ((request.method === 'POST' && path === '/api/requests') || (request.method === 'GET' && requestId && uuidPattern.test(requestId))) {
    try {
      let action;
      let body;
      if (request.method === 'POST') {
        const chunks = [];
        for await (const chunk of request) chunks.push(chunk);
        body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        action = 'create';
      } else {
        action = 'get';
        const viewerId = new URL(request.url, 'http://agentrail.local').searchParams.get('viewerId');
        body = { id: requestId, ...(viewerId ? { viewerId } : {}) };
      }
      const upstream = await fetch(supabaseUrl + '/functions/v1/payment-requests', {
        method: 'POST', headers: { 'content-type': 'application/json', apikey: supabaseKey },
        body: JSON.stringify({ ...body, action }), signal: AbortSignal.timeout(20_000)
      });
      response.writeHead(upstream.status, { 'content-type': 'application/json; charset=utf-8' }).end(await upstream.arrayBuffer());
    } catch {
      response.writeHead(400, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify({ error: 'Invalid request.' }));
    }
    return;
  }
  if (!['HEAD', 'GET'].includes(request.method)) {
    response.writeHead(405, { allow: 'GET, HEAD' }).end();
    return;
  }
  if (!entry) {
    response.writeHead(404).end('Not found');
    return;
  }
  try {
    const content = await readFile(new URL('./public/' + entry[0], import.meta.url));
    response.writeHead(200, { 'Content-Type': entry[1], 'Cache-Control': 'no-cache' });
    response.end(request.method === 'HEAD' ? undefined : content);
  } catch {
    response.writeHead(500).end('Unable to load AgentRail.');
  }
});

server.listen(port, process.env.HOST || '0.0.0.0', () => {
  console.log('AgentRail is ready at http://127.0.0.1:' + server.address().port + '/');
});
