const ALLOWED_ORIGINS = new Set([
  'https://king17gold.github.io',
  'https://agentrailbsc.netlify.app',
  'http://localhost:8000',
  'http://127.0.0.1:8000',
  ...(Deno.env.get('AGENTRAIL_PUBLIC_ORIGINS') || '').split(',').map(origin => origin.trim()).filter(Boolean)
]);
const REGISTRY = '0x60b9262456de011f7d15a54cdd8c48baaa8b022f';
const RPC = 'https://bsc-dataseed.bnbchain.org';
const USDC = '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d';
const UINT256_MAX = (1n << 256n) - 1n;
const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

const ROUND = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
  0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
  0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
  0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
  0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n
];
const ROTATION = [0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14].map(BigInt);
const rotate = (value: bigint, count: bigint) => BigInt.asUintN(64, (value << count) | (value >> (64n - count)));

function keccak256(input: string) {
  const bytes = new TextEncoder().encode(input);
  const rate = 136;
  const padded = new Uint8Array(rate * (Math.floor(bytes.length / rate) + 1));
  padded.set(bytes);
  padded[bytes.length] = 1;
  padded[padded.length - 1] |= 128;
  const state = Array<bigint>(25).fill(0n);
  const column = Array<bigint>(5);
  const rotated = Array<bigint>(25);
  for (let start = 0; start < padded.length; start += rate) {
    for (let i = 0; i < rate; i++) state[i >> 3] ^= BigInt(padded[start + i]) << BigInt(8 * (i % 8));
    for (const round of ROUND) {
      for (let x = 0; x < 5; x++) column[x] = state[x] ^ state[x + 5] ^ state[x + 10] ^ state[x + 15] ^ state[x + 20];
      for (let x = 0; x < 5; x++) {
        const theta = column[(x + 4) % 5] ^ rotate(column[(x + 1) % 5], 1n);
        for (let y = 0; y < 5; y++) {
          const i = x + 5 * y;
          rotated[y + 5 * ((2 * x + 3 * y) % 5)] = rotate(state[i] ^ theta, ROTATION[i]);
        }
      }
      for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) {
        state[x + 5 * y] = rotated[x + 5 * y] ^ (~rotated[(x + 1) % 5 + 5 * y] & rotated[(x + 2) % 5 + 5 * y]);
      }
      state[0] ^= round;
    }
  }
  return '0x' + Array.from({ length: 32 }, (_, i) =>
    Number((state[i >> 3] >> BigInt(8 * (i % 8))) & 255n).toString(16).padStart(2, '0')).join('');
}

const headersFor = (origin: string | null) => ({
  'Access-Control-Allow-Origin': origin || '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, payment-signature',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
  'Vary': 'Origin'
});
const json = (body: unknown, status = 200, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const word = (value: bigint | string) => BigInt(value).toString(16).padStart(64, '0');
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function amountAtomic(value: unknown) {
  if (typeof value !== 'string' || !/^(?:0|[1-9]\d{0,11})(?:\.\d{1,18})?$/.test(value)) throw new Error('Enter a valid USDC amount (up to 18 decimal places).');
  const [whole, fraction = ''] = value.split('.');
  const amount = BigInt(whole) * 10n ** 18n + BigInt((fraction + '0'.repeat(18)).slice(0, 18));
  if (amount <= 0n || amount > UINT256_MAX) throw new Error('Enter a positive USDC amount.');
  return amount.toString();
}

function cleanAgentId(value: unknown) {
  const agentId = String(value ?? '').trim().toLowerCase();
  if (!/^[a-z0-9]{1,63}\.ai$/.test(agentId)) throw new Error('Enter an exact .ai Agent ID.');
  return agentId;
}

async function rpc(method: string, params: unknown[]): Promise<any> {
  const response = await fetch(Deno.env.get('BSC_RPC_URL') || RPC, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(12_000)
  });
  if (!response.ok) throw new Error('BSC RPC is unavailable.');
  const result = await response.json();
  if (result.error || !Object.hasOwn(result, 'result')) throw new Error('BSC could not verify this Agent ID or transaction.');
  return result.result as string;
}

function decodeString(data: string) {
  if (!/^0x[0-9a-f]+$/i.test(data) || data.length < 130) throw new Error('The Agent ID registry returned invalid metadata.');
  const offset = Number(BigInt('0x' + data.slice(2, 66)));
  if (!Number.isSafeInteger(offset) || offset < 32 || offset > 4096 || offset % 32) throw new Error('The Agent ID registry returned invalid metadata.');
  const lengthStart = 2 + offset * 2;
  const length = Number(BigInt('0x' + data.slice(lengthStart, lengthStart + 64)));
  const start = lengthStart + 64;
  if (!Number.isSafeInteger(length) || length < 1 || length > 512 || start + length * 2 > data.length) throw new Error('The Agent ID registry returned invalid metadata.');
  const bytes = Uint8Array.from(data.slice(start, start + length * 2).match(/../g)!.map(hex => Number.parseInt(hex, 16)));
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

async function resolveAgent(agentId: string) {
  const token = BigInt(keccak256(agentId.slice(0, -3))).toString(16).padStart(64, '0');
  const [ownerData, uriData] = await Promise.all([
    rpc('eth_call', [{ to: REGISTRY, data: '0x6352211e' + token }, 'latest']),
    rpc('eth_call', [{ to: REGISTRY, data: '0xc87b56dd' + token }, 'latest'])
  ]);
  if (typeof ownerData !== 'string' || typeof uriData !== 'string') throw new Error('The Agent ID registry returned invalid metadata.');
  const owner = '0x' + ownerData.slice(-40).toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(owner) || /^0x0{40}$/.test(owner)) throw new Error('No matching Binance Agent ID was found on BNB Smart Chain.');
  const uri = new URL(decodeString(uriData));
  const label = agentId.slice(0, -3);
  if (uri.origin !== 'https://agentid.prd.space.id' || uri.username || uri.password || uri.search || uri.hash ||
      !['/metadata/' + label + '.json', '/metadata/' + agentId + '.json'].includes(uri.pathname)) {
    throw new Error('The official Agent ID metadata does not confirm this .ai name.');
  }
  return owner;
}

function getServiceKey() {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (legacy) return legacy;
  const keys = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (keys) {
    try { const parsed = JSON.parse(keys); if (typeof parsed.default === 'string') return parsed.default; } catch { /* Fail below. */ }
  }
  throw new Error('Supabase server key is unavailable.');
}

const projectUrl = () => {
  const value = Deno.env.get('SUPABASE_URL');
  if (!value) throw new Error('Supabase URL is unavailable.');
  return value.replace(/\/$/, '');
};

async function db(path: string, init: RequestInit = {}) {
  const key = getServiceKey();
  const response = await fetch(projectUrl() + '/rest/v1/' + path, {
    ...init,
    headers: {
      apikey: key,
      authorization: 'Bearer ' + key,
      'content-type': 'application/json',
      ...(init.headers || {})
    },
    signal: AbortSignal.timeout(12_000)
  });
  if (!response.ok) {
    const detail = await response.text();
    if (/Request creation limit reached/i.test(detail)) throw Object.assign(new Error('This Agent ID has reached the hourly request creation limit.'), { status: 429 });
    throw Object.assign(new Error('Database request failed.'), { status: response.status, detail });
  }
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

const hex = (bytes: Uint8Array) => [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
const digest = async (value: string) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))));
const randomToken = (bytes = 32) => hex(crypto.getRandomValues(new Uint8Array(bytes)));

async function loadRequest(id: string) {
  const rows = await db('payment_requests?select=id,agent_id,payee_address,amount_atomic,status,seen_count,created_at,expires_at,first_seen_at,confirmed_at,payment_tx_hash,payer_address&id=eq.' + id + '&limit=1');
  if (!Array.isArray(rows) || !rows[0]) throw Object.assign(new Error('Payment request not found.'), { status: 404 });
  return rows[0];
}

async function createRequest(body: Record<string, unknown>) {
  const agentId = cleanAgentId(body.agentId);
  const amount = amountAtomic(body.amountUsdc);
  const payee = await resolveAgent(agentId);
  const ownerToken = randomToken();
  const rows = await db('rpc/create_agentrail_payment_request', {
    method: 'POST', body: JSON.stringify({
      p_agent_id: agentId, p_payee_address: payee,
      p_amount_atomic: amount, p_owner_token_hash: await digest(ownerToken)
    })
  });
  const row = Array.isArray(rows) ? rows[0] : rows;
  return { id: row.id, agentId: row.agent_id, amountAtomic: row.amount_atomic, payeeAddress: row.payee_address,
    ownerToken, status: row.status, seenCount: row.seen_count, createdAt: row.created_at };
}

async function listRequests(body: Record<string, unknown>) {
  if (!Array.isArray(body.requests) || body.requests.length > 100) throw new Error('Invalid request list.');
  const result = [];
  for (const item of body.requests) {
    if (!item || typeof item !== 'object') continue;
    const { id, ownerToken } = item as Record<string, unknown>;
    if (typeof id !== 'string' || !uuidPattern.test(id) || typeof ownerToken !== 'string' || !/^[0-9a-f]{64}$/i.test(ownerToken)) continue;
    const hash = await digest(ownerToken);
    const rows = await db('payment_requests?select=id,agent_id,payee_address,amount_atomic,status,seen_count,created_at,first_seen_at,confirmed_at,payment_tx_hash,payer_address&id=eq.' + id + '&owner_token_hash=eq.' + hash + '&limit=1');
    if (Array.isArray(rows) && rows[0]) result.push(rows[0]);
  }
  return result;
}

const PUBLIC_COLUMNS = 'id,agent_id,payee_address,amount_atomic,status,seen_count,created_at,expires_at,first_seen_at,confirmed_at,payment_tx_hash,payer_address';

// Public request info only (the same fields a pay link shows). Never returns owner_token_hash.
async function listPublic(filter: string) {
  const rows = await db('payment_requests?select=' + PUBLIC_COLUMNS + '&' + filter + '&order=created_at.desc&limit=50');
  const list = Array.isArray(rows) ? rows : [];
  const settled = await Promise.all(list.map(row => row.status === 'submitted' ? confirmSubmitted(row) : row));
  return settled;
}

async function listByAgent(body: Record<string, unknown>) {
  return listPublic('agent_id=eq.' + cleanAgentId(body.agentId));
}

async function listByPayer(body: Record<string, unknown>) {
  const payer = String(body.payerAddress ?? '').toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(payer)) throw new Error('Invalid wallet address.');
  return listPublic('payer_address=eq.' + payer);
}

async function trackView(id: string, viewerId: string) {
  if (!/^[a-f0-9-]{36}$/i.test(viewerId)) throw new Error('Invalid view identifier.');
  const rows = await db('rpc/mark_agentrail_payment_request_seen', {
    method: 'POST', body: JSON.stringify({ p_request_id: id, p_viewer_hash: await digest(viewerId) })
  });
  return Number(rows);
}

async function confirmSubmitted(row: Record<string, unknown>) {
  if (row.status !== 'submitted' || typeof row.payment_tx_hash !== 'string') return row;
  try {
    const receipt = await rpc('eth_getTransactionReceipt', [row.payment_tx_hash]);
    if (!receipt) return row;
    if (receipt.status === '0x0') {
      await db('payment_requests?id=eq.' + row.id + '&status=eq.submitted', {
        method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ status: 'failed' })
      });
      return { ...row, status: 'failed' };
    }
    if (receipt.status !== '0x1' || !/^0x[0-9a-f]+$/i.test(String(receipt.blockNumber || ''))) return row;
    const transfer = (receipt.logs || []).find((log: Record<string, unknown>) => {
      const topics = log.topics as string[] | undefined;
      return String(log.address).toLowerCase() === USDC && topics?.[0]?.toLowerCase() === TRANSFER_TOPIC &&
        typeof topics[1] === 'string' && typeof topics[2] === 'string' && typeof log.data === 'string' &&
        '0x' + topics[2].slice(-40).toLowerCase() === String(row.payee_address).toLowerCase() &&
        BigInt(log.data) === BigInt(String(row.amount_atomic));
    });
    if (!transfer) return row;
    const currentBlock = await rpc('eth_blockNumber', []);
    const confirmations = BigInt(currentBlock) - BigInt(receipt.blockNumber) + 1n;
    if (confirmations < 3n) return row;
    const payerAddress = '0x' + (transfer.topics as string[])[1].slice(-40).toLowerCase();
    await db('payment_requests?id=eq.' + row.id + '&status=eq.submitted&payment_tx_hash=eq.' + row.payment_tx_hash, {
      method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ status: 'confirmed', payer_address: payerAddress, confirmed_at: new Date().toISOString() })
    });
    return { ...row, status: 'confirmed', payer_address: payerAddress, confirmed_at: new Date().toISOString() };
  } catch { return row; }
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin');
  const cors = headersFor(origin);
  if (origin && !ALLOWED_ORIGINS.has(origin)) return json({ error: 'Origin not allowed.' }, 403, cors);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST required.' }, 405, cors);
  try {
    const body = await req.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Invalid request body.');
    const action = body.action;
    if (action === 'create') return json(await createRequest(body), 201, cors);
    if (action === 'get') {
      const id = String(body.id ?? '');
      if (!uuidPattern.test(id)) throw new Error('Invalid payment request link.');
      const row = await loadRequest(id);
      const seenCount = body.viewerId ? await trackView(id, String(body.viewerId)) : row.seen_count;
      const current = await confirmSubmitted(row);
      return json({ ...current, seen_count: seenCount }, 200, cors);
    }
    if (action === 'list') return json({ requests: await listRequests(body) }, 200, cors);
    if (action === 'listByAgent') return json({ requests: await listByAgent(body) }, 200, cors);
    if (action === 'listByPayer') return json({ requests: await listByPayer(body) }, 200, cors);
    return json({ error: 'Unknown payment request action.' }, 400, cors);
  } catch (error) {
    const status = Number((error as { status?: number }).status) || 400;
    return json({ error: error instanceof Error ? error.message : 'Request failed.' }, status, cors);
  }
});
