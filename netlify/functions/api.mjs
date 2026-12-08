const supabaseUrl = 'https://onhpvbvzckkddgknjywj.supabase.co';
const supabaseKey = 'sb_publishable_PTjxfJPZL_WVG6QGNBG1yw_jxpQUDjn';
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export default async (request, context) => {
  const path = new URL(request.url).pathname;
  const requestId = path.match(/^\/api\/requests\/([0-9a-f-]+)$/i)?.[1];
  const payId = path.match(/^\/api\/pay\/([0-9a-f-]+)$/i)?.[1];
  const headers = {
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'cache-control': 'no-store'
  };
  if (request.method === 'GET' && payId && uuidPattern.test(payId)) {
    try {
      const upstream = await fetch(supabaseUrl + '/functions/v1/payment-requests', {
        method: 'POST', headers: { 'content-type': 'application/json', apikey: supabaseKey },
        body: JSON.stringify({ action: 'x402', id: payId, paymentSignature: request.headers.get('payment-signature') || '', resourceUrl: request.url }),
        signal: AbortSignal.timeout(180_000)
      });
      for (const name of ['content-type', 'payment-required', 'payment-response', 'retry-after']) {
        const value = upstream.headers.get(name);
        if (value) headers[name] = value;
      }
      return new Response(await upstream.arrayBuffer(), { status: upstream.status, headers });
    } catch {
      return Response.json({ error: 'Payment service unavailable.' }, { status: 503, headers });
    }
  }
  if ((request.method === 'POST' && path === '/api/requests') ||
      (request.method === 'GET' && requestId && uuidPattern.test(requestId))) {
    try {
      const body = request.method === 'POST'
        ? await request.json()
        : { id: requestId, ...(new URL(request.url).searchParams.get('viewerId') ? { viewerId: new URL(request.url).searchParams.get('viewerId') } : {}) };
      const action = request.method === 'POST' ? 'create' : 'get';
      const upstream = await fetch(supabaseUrl + '/functions/v1/payment-requests', {
        method: 'POST', headers: { 'content-type': 'application/json', apikey: supabaseKey },
        body: JSON.stringify({ ...body, action }), signal: AbortSignal.timeout(20_000)
      });
      headers['content-type'] = 'application/json; charset=utf-8';
      return new Response(await upstream.arrayBuffer(), { status: upstream.status, headers });
    } catch {
      return Response.json({ error: 'Invalid request.' }, { status: 400, headers });
    }
  }
  return new Response('Not found', { status: 404, headers });
};
