import { spawn } from 'node:child_process';
import { randomBytes, randomUUID, createCipheriv, createDecipheriv, createHash } from 'node:crypto';
import { mkdtemp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import express from 'express';
import QRCode from 'qrcode';

const app = express();
const PORT = Number(process.env.PORT || 10000);
const ORIGIN = 'https://agentrailbsc.netlify.app';
const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const BSC_RPC_URL = process.env.BSC_RPC_URL || 'https://bsc-dataseed.bnbchain.org';
const USDC = '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d';
const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const COOKIE = 'agentrail_payer';
const sessions = new Map();
const paying = new Set();
const ROOT = await mkdtemp(join(tmpdir(), 'agentrail-baw-'));

if (!SUPABASE_URL || !SUPABASE_KEY || !process.env.SESSION_ENC_KEY) throw new Error('Required service configuration is missing.');

function encryptionKey() {
  const value = process.env.SESSION_ENC_KEY;
  if (/^[0-9a-f]{64}$/i.test(value)) return Buffer.from(value, 'hex');
  const decoded = Buffer.from(value, 'base64');
  if (decoded.length === 32) return decoded;
  if (value.length >= 32) return createHash('sha256').update(value).digest();
  throw new Error('SESSION_ENC_KEY must contain at least 32 random characters.');
}

function encrypt(value) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  return JSON.stringify({ v: 1, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: ciphertext.toString('base64') });
}

function decrypt(blob) {
  const value = JSON.parse(blob);
  if (value.v !== 1) throw new Error('Unsupported encrypted session format.');
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(value.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(value.tag, 'base64'));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(value.data, 'base64')), decipher.final()]).toString('utf8'));
}

function payerDirectory(payerId) { return join(ROOT, payerId); }

async function db(path, init = {}) {
  const response = await fetch(SUPABASE_URL + '/rest/v1/' + path, {
    ...init,
    headers: { apikey: SUPABASE_KEY, authorization: 'Bearer ' + SUPABASE_KEY, 'content-type': 'application/json', ...(init.headers || {}) },
    signal: AbortSignal.timeout(15_000)
  });
  const text = await response.text();
  if (!response.ok) throw Object.assign(new Error('Supabase request failed.'), { status: response.status });
  return text ? JSON.parse(text) : null;
}

async function readSession(payerId) {
  const rows = await db('wallet_sessions?select=blob&payer_id=eq.' + encodeURIComponent(payerId) + '&limit=1');
  if (!Array.isArray(rows) || !rows[0]?.blob) return { version: 1, files: [] };
  try { return decrypt(rows[0].blob); } catch { return { version: 1, files: [] }; }
}

async function restoreSession(payerId) {
  const folder = payerDirectory(payerId);
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true, mode: 0o700 });
  const snapshot = await readSession(payerId);
  for (const file of snapshot.files) {
    if (typeof file.path !== 'string' || file.path.startsWith('/') || file.path.split(/[\\/]/).includes('..')) continue;
    const destination = resolve(folder, file.path);
    if (!destination.startsWith(folder + sep)) continue;
    await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
    await writeFile(destination, Buffer.from(file.content, 'base64'), { mode: 0o600 });
  }
  return folder;
}

async function saveSession(payerId, folder) {
  const files = [];
  let totalBytes = 0;
  async function visit(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) await visit(path);
      else if (entry.isFile()) {
        const info = await stat(path);
        totalBytes += info.size;
        if (totalBytes > 4 * 1024 * 1024 || files.length >= 300) throw new Error('Wallet session data exceeds the storage limit.');
        files.push({ path: relative(folder, path), content: (await readFile(path)).toString('base64') });
      }
    }
  }
  await visit(folder);
  const blob = encrypt({ version: 1, files });
  await db('wallet_sessions?on_conflict=payer_id', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ payer_id: payerId, blob, updated_at: new Date().toISOString() })
  });
}

async function deleteSession(payerId) {
  await db('wallet_sessions?payer_id=eq.' + encodeURIComponent(payerId), { method: 'DELETE' });
  await rm(payerDirectory(payerId), { recursive: true, force: true });
}

function parseJson(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('Binance Agentic Wallet returned an invalid JSON response.');
  return JSON.parse(text.slice(start, end + 1));
}

function bawError(output) {
  const parsed = (() => { try { return parseJson(output); } catch { return null; } })();
  const detail = parsed?.error || parsed?.data || {};
  const name = String(detail.name || detail.code || parsed?.name || 'BAW_COMMAND_FAILED');
  const message = String(detail.message || parsed?.message || 'Binance Agentic Wallet command failed.');
  return Object.assign(new Error(message.replace(/(token|clientId|authorization|private.?key)\s*[:=]\s*[^\s,;]+/ig, '$1=[redacted]')),
    { code: name, baw: { success: false, error: { name, ...(detail.code ? { code: detail.code } : {}), message, ...(detail.data ? { data: detail.data } : {}) } } });
}

function runBaw(payerId, args) {
  const previous = commandQueues.get(payerId) || Promise.resolve();
  const task = previous.catch(() => {}).then(() => runBawUnlocked(payerId, args));
  commandQueues.set(payerId, task);
  task.then(() => { if (commandQueues.get(payerId) === task) commandQueues.delete(payerId); }, () => { if (commandQueues.get(payerId) === task) commandQueues.delete(payerId); });
  return task;
}

const commandQueues = new Map();
function runBawUnlocked(payerId, args) {
  return restoreSession(payerId).then(folder => new Promise((resolveCommand, rejectCommand) => {
    const child = spawn('baw', [...args, '--json'], { env: { ...process.env, BINANCE_BAW_DIR: folder }, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let finished = false;
    const timer = setTimeout(() => child.kill('SIGTERM'), 6 * 60_000);
    child.stdout.on('data', chunk => { stdout += chunk; if (stdout.length > 1_000_000) child.kill('SIGTERM'); });
    child.stderr.on('data', chunk => { stderr += chunk; if (stderr.length > 1_000_000) child.kill('SIGTERM'); });
    child.on('error', error => { if (finished) return; finished = true; clearTimeout(timer); rejectCommand(Object.assign(new Error('Binance Agentic Wallet CLI could not start.'), { cause: error })); });
    child.on('close', async exitCode => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      const output = (stdout || stderr).trim();
      try {
        const result = parseJson(output);
        if (exitCode !== 0 || result.success === false) throw bawError(output);
        await saveSession(payerId, folder);
        resolveCommand(result);
      } catch (error) { rejectCommand(error); }
    });
  }));
}

function responseError(res, error) {
  const status = Number(error.status) || 400;
  const code = String(error.code || error.name || 'REQUEST_FAILED');
  const message = String(error.message || 'Request failed.');
  res.status(status).json({ error: code, message, ...(error.extra || {}), ...(error.baw ? { baw: error.baw } : {}) });
}

function payer(req, res) {
  let payerId = req.cookies[COOKIE];
  if (!/^[0-9a-f-]{36}$/i.test(payerId || '')) {
    payerId = randomUUID();
    res.cookie(COOKIE, payerId, { httpOnly: true, secure: true, sameSite: 'none', path: '/', maxAge: 30 * 86400_000 });
  }
  return payerId;
}

function isBinanceUrl(value) {
  try { const url = new URL(String(value)); return url.protocol === 'https:' && /(^|\.)binance\.com$/.test(url.hostname); } catch { return false; }
}
const PAY_CONTRACT = (process.env.AGENTRAIL_PAY_CONTRACT || '0x8e389F7a046104aCAe8C221682b2A1C2D575bE34').trim();
if (!/^0x[0-9a-f]{40}$/i.test(PAY_CONTRACT)) throw new Error('AGENTRAIL_PAY_CONTRACT must be a contract address.');

const word = value => BigInt(value).toString(16).padStart(64, '0');
const addressWord = address => {
  if (!/^0x[0-9a-f]{40}$/i.test(address)) throw new Error('Invalid address.');
  return address.slice(2).toLowerCase().padStart(64, '0');
};
// bytes32 request id: the 16 bytes of the request UUID, left-aligned.
const requestIdBytes32 = uuid => '0x' + uuid.replace(/-/g, '').toLowerCase().padEnd(64, '0');
const approveData = (spender, amountAtomic) => '0x095ea7b3' + addressWord(spender) + word(amountAtomic);
const payData = (uuid, payee, amountAtomic) => '0x97d4df67' + requestIdBytes32(uuid).slice(2) + addressWord(payee) + word(amountAtomic);

async function rpc(method, params) {
  const response = await fetch(BSC_RPC_URL, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(12_000)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.error || !Object.hasOwn(result, 'result')) throw failure(503, 'BSC_RPC_UNAVAILABLE', 'BNB Smart Chain RPC is unavailable. Please try again.');
  return result.result;
}

const readUint = async data => BigInt(await rpc('eth_call', [{ to: USDC, data }, 'latest']) || '0x0');

async function waitForReceipt(txHash, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const receipt = await rpc('eth_getTransactionReceipt', [txHash]).catch(() => null);
    if (receipt?.status === '0x1') return receipt;
    if (receipt?.status === '0x0') throw failure(400, 'APPROVE_FAILED', 'The USDC approval transaction failed on BNB Smart Chain.');
    await new Promise(resolve => setTimeout(resolve, 2000));
  }
  throw failure(504, 'APPROVE_PENDING', 'The USDC approval is still pending on BNB Smart Chain. Wait a moment, then press Pay again.');
}

function failure(status, code, message, extra) {
  return Object.assign(new Error(message), { status, code, ...(extra ? { extra } : {}) });
}

function devModeError(error) {
  const numeric = Number(error?.baw?.error?.code);
  const name = String(error?.code || '');
  if (numeric === 351802 || numeric === 351804 || (/DEV_?MODE/i.test(name) && !/RISK_BLOCKED/i.test(name))) {
    return failure(409, 'DEV_MODE_OFF', String(error.message || 'Developer Mode is not available.'));
  }
  return null;
}

// One Developer Mode contract call: preview -> risk check -> execute. Returns the broadcast tx hash.
async function contractCall(payerId, from, to, inputData) {
  let preview;
  try {
    preview = statusData(await runBaw(payerId, ['contract-call', 'preview', '--binanceChainId', '56', '--from', from, '--to', to,
      '--value', '0', '--inputData', inputData]));
  } catch (error) {
    const dev = devModeError(error);
    if (dev) throw dev;
    if (/INSUFFICIENT_GAS/i.test(String(error.code))) throw failure(400, 'INSUFFICIENT_GAS', 'Your Agentic Wallet needs a little BNB on BNB Smart Chain for gas (about 0.0001 BNB). Add some, then press Pay again.');
    if (/RISK_BLOCKED/i.test(String(error.code))) throw failure(400, 'RISK_BLOCKED', error.message || 'Binance blocked this transaction as high risk.');
    throw error;
  }
  // Block on RISK items; CAUTION items are informational and do not stop the payment the payer just confirmed.
  const riskItems = [...(preview.risks?.riskDetails || []),
    ...Object.values(preview.risks?.addresses || {}).flatMap(entry => entry?.riskDetails || [])];
  const blocking = riskItems.filter(item => String(item?.riskType || 'RISK').toUpperCase() !== 'CAUTION');
  if (riskItems.length) console.log('contract-call preview risks:', JSON.stringify(riskItems.map(item => ({ code: item.code, title: item.title, riskType: item.riskType }))));
  if (blocking.length) throw failure(400, 'RISK_BLOCKED', blocking.map(item => [item.title, item.description].filter(Boolean).join(': ')).join(' | '));
  if (preview.simulationResult?.simulationErrorDetail) throw failure(400, 'SIMULATION_FAILED', String(preview.simulationResult.simulationErrorDetail));
  if (typeof preview.requestId !== 'string' || !preview.requestId) throw failure(400, 'PREVIEW_FAILED', 'Binance did not return a preview for this payment.');
  let executed;
  try { executed = statusData(await runBaw(payerId, ['contract-call', 'execute', '--requestId', preview.requestId])); }
  catch (error) {
    if (/INSUFFICIENT_GAS/i.test(String(error.code))) throw failure(400, 'INSUFFICIENT_GAS', 'Your Agentic Wallet needs a little BNB on BNB Smart Chain for gas (about 0.0001 BNB). Add some, then press Pay again.');
    throw devModeError(error) || error;
  }
  if (!executed.txHash) throw failure(409, 'APP_CONFIRMATION_REQUIRED', (executed.message || 'Please confirm this transaction in the Binance App') + ', then press Pay again.');
  if (!/^0x[0-9a-f]{64}$/i.test(executed.txHash)) throw failure(400, 'EXECUTE_FAILED', 'Binance Agentic Wallet did not return a transaction hash.');
  return executed.txHash;
}

// Pays through the AgentRailPay contract: approve exactly the amount if needed, wait for it, then pay(requestId, payee, amount).
async function payThroughContract(payerId, request) {
  const amountAtomic = BigInt(String(request.amount_atomic));
  const settings = statusData(await runBaw(payerId, ['wallet', 'settings']));
  const dev = settings.devMode || {};
  if (!dev.enabled || (dev.expiresAt != null && Number(dev.expiresAt) * 1000 < Date.now())) throw failure(409, 'DEV_MODE_OFF', 'Developer Mode is off.');
  const addresses = statusData(await runBaw(payerId, ['wallet', 'address'])).addresses || [];
  const from = addresses.find(item => String(item.binanceChainId) === '56')?.address;
  if (!from) throw failure(400, 'WALLET_ADDRESS_UNAVAILABLE', 'The payer BSC address is unavailable.');
  if (from.toLowerCase() === String(request.payee_address).toLowerCase()) throw failure(400, 'SELF_PAYMENT', 'The payer and the recipient are the same wallet.');
  const balance = await readUint('0x70a08231' + addressWord(from));
  if (balance < amountAtomic) throw failure(400, 'INSUFFICIENT_USDC', 'Your Agentic Wallet does not have enough USDC on BNB Smart Chain for this payment.');
  const allowance = await readUint('0xdd62ed3e' + addressWord(from) + addressWord(PAY_CONTRACT));
  if (allowance < amountAtomic) {
    const approveHash = await contractCall(payerId, from, USDC, approveData(PAY_CONTRACT, amountAtomic));
    await waitForReceipt(approveHash);
  }
  const txHash = await contractCall(payerId, from, PAY_CONTRACT, payData(request.id, request.payee_address, amountAtomic));
  return { txHash, from };
}

function pendingLogin(payerId) {
  for (const [qrCodeId, entry] of sessions) {
    if (entry.payerId === payerId && entry.state === 'WAITING_APP' && Number(entry.expireAt) > Date.now()) return { qrCodeId, entry };
  }
  return null;
}
function statusData(result) { return result?.data || {}; }
function terminal(error) {
  return ['LOGIN_EXPIRED', 'LOGIN_REJECTED', 'LOGIN_CANCELLED', 'PAIRING_LOCKED', 'NO_PENDING_LOGIN'].includes(error.code);
}

app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  const origin = req.get('origin');
  if (origin && origin !== ORIGIN) return res.status(403).json({ error: 'ORIGIN_NOT_ALLOWED' });
  if (origin === ORIGIN) {
    res.set('Access-Control-Allow-Origin', ORIGIN);
    res.set('Access-Control-Allow-Credentials', 'true');
    res.set('Access-Control-Allow-Headers', 'Content-Type');
    res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.vary('Origin');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  if (['POST', 'DELETE'].includes(req.method) && origin !== ORIGIN && process.env.NODE_ENV === 'production') return res.status(403).json({ error: 'ORIGIN_REQUIRED' });
  next();
});
app.use(express.json({ limit: '16kb' }));
app.use((req, res, next) => {
  req.cookies = Object.fromEntries((req.get('cookie') || '').split(';').map(part => {
    const index = part.indexOf('=');
    return index < 0 ? ['', ''] : [part.slice(0, index).trim(), decodeURIComponent(part.slice(index + 1).trim())];
  }).filter(([key]) => key));
  next();
});

app.get('/health', (_req, res) => res.json({ ok: true }));

app.get('/wallet/me', async (req, res) => {
  const payerId = payer(req, res);
  if (pendingLogin(payerId)) return res.json({ connected: false });
  try {
    const status = statusData(await runBaw(payerId, ['wallet', 'status']));
    if (status.status !== 'CONNECTED') { await deleteSession(payerId).catch(() => {}); return res.json({ connected: false }); }
    const addressResult = await runBaw(payerId, ['wallet', 'address']);
    const balanceResult = await runBaw(payerId, ['wallet', 'balance', '--binanceChainId', '56', '--tokenAddress', USDC]);
    const settingsResult = await runBaw(payerId, ['wallet', 'settings']);
    const addresses = statusData(addressResult).addresses || [];
    const address = addresses.find(item => String(item.binanceChainId) === '56')?.address;
    const balances = Array.isArray(statusData(balanceResult)) ? statusData(balanceResult) : [];
    const usdcBalance = balances.find(item => String(item.binanceChainId) === '56' && String(item.address || item.contractAddress || '').toLowerCase() === USDC.toLowerCase())?.balance || '0';
    const settings = statusData(settingsResult);
    return res.json({ connected: true, address: address || null, usdcBalance, sessionExpireTime: settings.sessionExpireTime || null });
  } catch (error) {
    if (terminal(error)) await deleteSession(payerId).catch(() => {});
    if (error.code === 'UNCONNECTED' || error.code === 'NOT_CONNECTED') return res.json({ connected: false });
    return responseError(res, error);
  }
});

app.post('/wallet/connect/start', async (req, res) => {
  const payerId = payer(req, res);
  const pending = pendingLogin(payerId);
  if (pending) return res.json({ loginUrl: pending.entry.loginUrl, qrCodeId: pending.qrCodeId, expireAt: pending.entry.expireAt, qrCodeDataUrl: pending.entry.qrCodeDataUrl });
  try {
    const result = statusData(await runBaw(payerId, ['auth', 'signin']));
    if (result.status === 'ALREADY_CONNECTED') return res.json({ state: 'CONNECTED' });
    if (!isBinanceUrl(result.urlForWeb)) throw new Error('Binance returned an unexpected sign-in URL.');
    const qrCodeDataUrl = await QRCode.toDataURL(result.urlForWeb, { margin: 1, width: 240 });
    const current = { payerId, state: 'WAITING_APP', expireAt: result.expireAt, loginUrl: result.urlForWeb, qrCodeDataUrl };
    sessions.set(result.qrCodeId, current);
    runBaw(payerId, ['auth', 'verify', '--qrCodeId', result.qrCodeId]).then(verifyResult => {
      if (statusData(verifyResult).status === 'PAIRING_REQUIRED') current.state = 'ENTER_CODE';
      else if (statusData(verifyResult).status === 'SUCCESS') current.state = 'CONNECTED';
      else { current.state = 'FAILED'; current.error = statusData(verifyResult).status || 'SIGNIN_FAILED'; }
    }).catch(async error => {
      if (terminal(error)) await deleteSession(payerId).catch(() => {});
      current.state = 'FAILED';
      current.error = error.code || error.message;
    });
    return res.json({ loginUrl: result.urlForWeb, qrCodeId: result.qrCodeId, expireAt: result.expireAt, qrCodeDataUrl });
  } catch (error) { return responseError(res, error); }
});

app.get('/wallet/connect/state', (req, res) => {
  const payerId = payer(req, res);
  const entry = sessions.get(String(req.query.qrCodeId || ''));
  if (!entry || entry.payerId !== payerId) return res.status(404).json({ state: 'FAILED', error: 'NO_PENDING_LOGIN' });
  if (Number(entry.expireAt) > 0 && Number(entry.expireAt) < Date.now() && entry.state !== 'CONNECTED') {
    entry.state = 'FAILED'; entry.error = 'LOGIN_EXPIRED';
  }
  return res.json({ state: entry.state, ...(entry.error ? { error: entry.error } : {}), ...(entry.attemptsLeft != null ? { attemptsLeft: entry.attemptsLeft } : {}) });
});

app.post('/wallet/connect/code', async (req, res) => {
  const payerId = payer(req, res);
  const { qrCodeId, code } = req.body || {};
  const entry = sessions.get(String(qrCodeId || ''));
  if (!entry || entry.payerId !== payerId || entry.state !== 'ENTER_CODE') return res.status(404).json({ state: 'FAILED', error: 'NO_PENDING_LOGIN' });
  if (typeof code !== 'string' || !/^[a-z0-9]{6}$/i.test(code)) return res.status(400).json({ state: 'ENTER_CODE', error: 'Enter the 6-character code shown in your Binance App.' });
  try {
    const result = statusData(await runBaw(payerId, ['auth', 'verify', '--qrCodeId', String(qrCodeId), '--code', code.toUpperCase()]));
    if (result.status !== 'SUCCESS') throw Object.assign(new Error(String(result.status || 'SIGNIN_FAILED')), { code: String(result.status || 'SIGNIN_FAILED') });
    const status = statusData(await runBaw(payerId, ['wallet', 'status']));
    if (status.status !== 'CONNECTED') throw Object.assign(new Error('Wallet sign-in did not finish. Please try again.'), { code: 'NOT_CONNECTED' });
    entry.state = 'CONNECTED';
    return res.json({ state: 'CONNECTED' });
  } catch (error) {
    if (error.code === 'PAIRING_CODE_INVALID') {
      entry.attemptsLeft = error.baw?.error?.data?.attemptsLeft ?? null;
      return res.status(400).json({ state: 'ENTER_CODE', attemptsLeft: entry.attemptsLeft, error: 'PAIRING_CODE_INVALID' });
    }
    if (terminal(error)) await deleteSession(payerId).catch(() => {});
    entry.state = 'FAILED'; entry.error = error.code || error.message;
    return res.status(400).json({ state: 'FAILED', error: entry.error, ...(error.baw ? { baw: error.baw } : {}) });
  }
});

app.post('/wallet/pay', async (req, res) => {
  const payerId = payer(req, res);
  const id = String(req.body?.requestId || '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return res.status(400).json({ error: 'INVALID_REQUEST_ID' });
  if (paying.has(id)) return res.status(409).json({ error: 'REQUEST_NOT_OPEN' });
  paying.add(id);
  try {
    const wallet = statusData(await runBaw(payerId, ['wallet', 'status']));
    if (wallet.status !== 'CONNECTED') return res.status(409).json({ error: 'NOT_CONNECTED' });
    const rows = await db('payment_requests?select=id,agent_id,payee_address,amount_atomic::text,status,expires_at&id=eq.' + id + '&limit=1');
    const request = rows?.[0];
    if (!request) return res.status(404).json({ error: 'REQUEST_NOT_FOUND' });
    if (!['created', 'seen'].includes(request.status)) return res.status(409).json({ error: 'REQUEST_NOT_OPEN' });
    if (request.expires_at && Date.parse(request.expires_at) <= Date.now()) return res.status(410).json({ error: 'REQUEST_EXPIRED' });
    let txHash;
    let payerAddress;
    try { ({ txHash, from: payerAddress } = await payThroughContract(payerId, request)); }
    catch (error) {
      if (terminal(error) || ['UNCONNECTED', 'NOT_CONNECTED'].includes(error.code)) {
        await deleteSession(payerId).catch(() => {});
        return res.status(409).json({ error: 'SESSION_EXPIRED' });
      }
      error.extra = { ...(error.extra || {}), address: request.payee_address };
      throw error;
    }
    const updated = await db('payment_requests?id=eq.' + id + '&status=in.(created,seen)', {
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: 'submitted', payment_tx_hash: txHash.toLowerCase(), ...(/^0x[0-9a-f]{40}$/i.test(payerAddress || '') ? { payer_address: payerAddress.toLowerCase() } : {}) })
    });
    if (!Array.isArray(updated) || !updated.length) return res.status(409).json({ error: 'REQUEST_NOT_OPEN' });
    return res.json({ txHash: txHash.toLowerCase() });
  } catch (error) { return responseError(res, error); }
  finally { paying.delete(id); }
});

app.post('/wallet/disconnect', async (req, res) => {
  const payerId = payer(req, res);
  try {
    await runBaw(payerId, ['auth', 'signout']);
    await deleteSession(payerId);
    for (const [id, entry] of sessions) if (entry.payerId === payerId) sessions.delete(id);
    return res.json({ disconnected: true });
  } catch (error) {
    await deleteSession(payerId).catch(() => {});
    return responseError(res, error);
  }
});

const sweep = setInterval(() => {
  for (const [id, entry] of sessions) if (Number(entry.expireAt) > 0 && Number(entry.expireAt) + 60_000 < Date.now()) sessions.delete(id);
}, 60_000);
sweep.unref();

app.listen(PORT, '0.0.0.0', () => console.log('AgentRail wallet service ready.'));
