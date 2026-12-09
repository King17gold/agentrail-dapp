import { formatUnits, rpcProvider } from './evm.mjs';
import { CHAIN, USDC, normalizeAgentName, offerAmount, resolveAgentId } from './checkout.mjs';
import { walletServiceUrl } from './wallet-config.mjs';
import { initWebInstall, onAppleMobile } from './mobile.mjs';
import { drawNetwork, paintIcons } from './visuals.mjs';
import { html, icon, tokenIcon } from './views.mjs';

const $ = selector => document.querySelector(selector);
const main = $('#main');
const dialog = $('#dialog');
const install = initWebInstall($('[data-action="install"]'));
const provider = rpcProvider(CHAIN.rpc);
const requestsKey = 'agentrail-payment-requests-v1';
const draftKey = 'agentrail-seller-draft-v1';
const viewerKey = 'agentrail-payment-viewer-v1';
const historyAgentsKey = 'agentrail-history-agents-v1';
const pages = { pay: 'Pay', receive: 'Receive', requests: 'Requests', request: 'Payment request', activity: 'Activity' };
let page = 'pay';
let savedDraft = readDraft();
let paymentRequests = readPaymentRequests();
let openedRequest;
let openedRequestId;
let walletMe = { connected: false };
let connectFlow;
let payError = '';
let codeError = '';
let payAgentId = '';
let payAmount = '';
let payResolved = null;
let requestPollTimer;
let connectPollId;

document.title = 'AgentRail';

function readDraft() {
  try {
    const draft = JSON.parse(localStorage.getItem(draftKey) || 'null');
    return draft ? { agentId: normalizeAgentName(draft.agentId), amountUsdc: formatAmount(draft.amountUsdc) } : null;
  } catch { return null; }
}

function formatAmount(value) {
  return formatUnits(offerAmount(String(value ?? '')), USDC.decimals);
}

function readPaymentRequests() {
  try {
    const rows = JSON.parse(localStorage.getItem(requestsKey) || '[]');
    return Array.isArray(rows) ? rows.filter(row => typeof row.id === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(row.id) &&
      (row.ownerToken === undefined || (typeof row.ownerToken === 'string' && /^[0-9a-f]{64}$/i.test(row.ownerToken))) && typeof row.agentId === 'string').slice(0, 100) : [];
  } catch { return []; }
}

function readHistoryAgents() {
  try {
    const names = JSON.parse(localStorage.getItem(historyAgentsKey) || '[]');
    return Array.isArray(names) ? names.filter(name => typeof name === 'string' && /^[a-z0-9]{1,63}\.ai$/.test(name)).slice(0, 10) : [];
  } catch { return []; }
}

function rememberHistoryAgent(agentId) {
  const name = String(agentId || '').trim().toLowerCase();
  if (!/^[a-z0-9]{1,63}\.ai$/.test(name)) return;
  const names = [name, ...readHistoryAgents().filter(item => item !== name)].slice(0, 10);
  try { localStorage.setItem(historyAgentsKey, JSON.stringify(names)); } catch { /* storage full or blocked */ }
}

function savePaymentRequests() {
  localStorage.setItem(requestsKey, JSON.stringify(paymentRequests.slice(0, 100)));
}

function requestUrl(row) {
  return new URL('/#request/' + encodeURIComponent(row.id), location.origin).href;
}

async function requestApi(body) {
  let response;
  if (body.action === 'create') response = await fetch('/api/requests', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(25_000)
  });
  else if (body.action === 'get') {
    const viewerId = body.viewerId || viewerIdForBrowser();
    response = await fetch('/api/requests/' + encodeURIComponent(body.id) + '?viewerId=' + encodeURIComponent(viewerId), { signal: AbortSignal.timeout(25_000) });
  } else if (['list', 'listByAgent', 'listByPayer'].includes(body.action)) response = await fetch('https://onhpvbvzckkddgknjywj.supabase.co/functions/v1/payment-requests', {
    method: 'POST', headers: { 'content-type': 'application/json', apikey: 'sb_publishable_PTjxfJPZL_WVG6QGNBG1yw_jxpQUDjn' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(25_000)
  });
  else throw new Error('Unsupported request action.');
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'The payment request service could not complete this action.');
  return result;
}

function viewerIdForBrowser() {
  try {
    let value = localStorage.getItem(viewerKey);
    if (!value) { value = crypto.randomUUID(); localStorage.setItem(viewerKey, value); }
    return value;
  } catch { return crypto.randomUUID(); }
}

// Wallet calls go to the same origin (/wallet/*, proxied to the wallet service by Netlify) so the
// session cookie is a first-party cookie and survives refreshes. A non-empty walletServiceUrl
// (native app builds) calls the wallet service directly.
async function walletApi(path, options = {}) {
  let response;
  try {
    response = await fetch((walletServiceUrl || '') + path, {
      ...options, credentials: walletServiceUrl ? 'include' : 'same-origin', cache: 'no-store', signal: options.signal || AbortSignal.timeout(30_000),
      headers: { ...(options.body ? { 'content-type': 'application/json' } : {}), ...(options.headers || {}) }
    });
  } catch (cause) {
    const error = new Error('Could not reach the wallet service. Please try again.');
    error.transient = true;
    throw error;
  }
  const result = await response.json().catch(() => null);
  if (!response.ok || result === null) {
    const body = result || {};
    const error = new Error(body.message || body.error || 'Wallet service request failed.');
    error.code = body.error;
    error.detail = body;
    error.transient = result === null || response.status >= 502;
    throw error;
  }
  return result;
}

function devModeMessage() {
  return 'Turn on Developer Mode in your Binance App (Agentic Wallet > Settings > Developer Mode), then press Pay again. AgentRail pays through its BNB Chain contract, which needs Developer Mode.';
}

// Restores the connected state on page load. The wallet service may be waking up (free plan), so
// transient failures are retried instead of dropping the user back to "Connect".
async function refreshWallet() {
  for (let attempt = 0; attempt < 4; attempt++) {
    try { walletMe = await walletApi('/wallet/me'); break; }
    catch (error) {
      if (!error.transient || attempt === 3) { walletMe = { connected: false }; break; }
      await new Promise(resolve => setTimeout(resolve, 2000 * (attempt + 1)));
    }
  }
  render();
  if (page === 'requests' || page === 'activity') refreshPaymentRequests().catch(() => {});
}

function normalizeStatus(status) {
  return ({ created: 'Created', seen: 'Seen', submitted: 'Submitted', confirmed: 'Confirmed', failed: 'Failed' })[status] || 'Created';
}

const requestAmount = row => formatUnits(String(row.amount_atomic ?? row.amountAtomic), USDC.decimals);
const chainLink = hash => 'https://bscscan.com/tx/' + encodeURIComponent(hash);
const errorSlot = '<p class="form-error" role="alert"></p>';
const textField = (label, name, placeholder, max, value = '', mode = 'text') =>
  '<div><div class="label-row"><label for="' + name + '">' + label + '</label></div><div class="control"><input id="' + name + '" name="' + name + '" maxlength="' + max + '" value="' +
  html(value) + '" placeholder="' + placeholder + '" inputmode="' + mode + '" spellcheck="false" autocapitalize="none" autocomplete="off" required></div></div>';

function panel(title, subtitle, body, glyph = 'wallet') {
  return '<section class="panel pay"><header class="pay-title"><div><h2>' + html(title) + '</h2><p>' + html(subtitle) +
    '</p></div><span class="feature-icon" data-icon="' + glyph + '"></span></header>' + body + '</section>';
}

function meta(rows) {
  return '<dl class="metadata">' + rows.map(([label, value]) => '<div><dt>' + html(label) + '</dt><dd class="break">' + html(value) + '</dd></div>').join('') + '</dl>';
}

function hero() {
  return '<section class="panel hero report-hero"><canvas class="hero-art" aria-hidden="true"></canvas><div class="hero-label">' + icon('shield') +
    'BNB Smart Chain</div><div class="hero-value">Pay a Binance Agent ID</div><p class="hero-detail">One sign-in connects your Binance Agentic Wallet for this browser.</p>' +
    '<div class="hero-actions"><a class="button" href="#receive">' + icon('link') + 'Share a payment link</a></div></section>';
}

function walletStateMarkup(request) {
  const amount = request ? requestAmount(request) : (payAmount || '0.00');
  const rows = request ? [['Agent ID', request.agent_id], ['Resolved address', request.payee_address], ['Amount', amount + ' USDC']] :
    [['Agent ID', payAgentId || 'Enter the recipient Agent ID'], ['Resolved address', payResolved?.wallet || 'Resolve the Agent ID to continue'], ['Amount', amount + ' USDC']];
  const details = meta(rows);
  const txHash = request?.payment_tx_hash;
  let result = '';
  if (request?.status === 'confirmed') result = '<p class="callout success">Confirmed on BNB Smart Chain</p>' + transactionLink(txHash);
  else if (request?.status === 'failed') result = '<p class="callout warning">The transaction failed on BNB Smart Chain.</p>' + transactionLink(txHash);
  else if (request?.status === 'submitted') result = '<p class="callout">Submitted. Waiting for BNB Smart Chain confirmation.</p>' + transactionLink(txHash);
  else if (walletMe.connected) result = '<div class="wallet-session"><p class="callout">Connected · ' + html(shortAddress(walletMe.address)) +
    '<br>USDC balance: ' + html(walletMe.usdcBalance || '0') + '<br>Session expires ' + html(formatSessionTime(walletMe.sessionExpireTime)) +
    '</p><button type="button" class="link-button" data-action="disconnect">Disconnect</button></div>';
  else if (connectFlow?.state === 'WAITING_APP' || connectFlow?.state === 'ENTER_CODE') {
    result = '<div class="signin-flow"><a class="button" href="' + html(connectFlow.loginUrl) + '" target="_blank" rel="noopener noreferrer">Open in Binance ' + icon('external') + '</a>' +
      (connectFlow.qrCodeDataUrl ? '<img class="wallet-qr" src="' + html(connectFlow.qrCodeDataUrl) + '" alt="Sign-in QR code for Binance Agentic Wallet">' : '') +
      '<p>Confirm the sign-in in your Binance App</p>' + (connectFlow.state === 'WAITING_APP' ? '<p class="signin-wait"><span class="spinner" aria-hidden="true"></span>Waiting for Binance App confirmation…</p>' :
        '<form class="form" id="wallet-code" novalidate>' + textField('Enter the code shown in your Binance App', 'code', '6-character code', 6, '', 'text') +
        '<p class="form-error" role="alert">' + html(codeError) + '</p><button class="button primary full" type="submit">Submit code ' + icon('arrow') + '</button></form>') + '</div>';
  } else if (connectFlow?.state === 'FAILED') {
    result = '<p class="callout warning">' + html(connectFlow.error || 'Sign-in failed.') + '</p><button type="button" class="button" data-action="connect-retry">Try again</button>';
  } else if (payError) result = '<p class="form-error" role="alert">' + html(payError) + '</p>';
  if (walletMe.connected && payError) result += '<p class="form-error" role="alert">' + html(payError) + '</p>';

  let button = '';
  if (!['submitted', 'confirmed', 'failed'].includes(request?.status)) {
    const label = walletMe.connected ? 'Pay ' + amount + ' USDC' : 'Connect Binance Agentic Wallet';
    const disabled = walletMe.connected && (request ? !request.payee_address : (!payAgentId || !payAmount));
    button = '<button class="button primary full" type="button" data-action="payer-main" ' + (disabled ? 'disabled' : '') + '>' +
      icon(walletMe.connected ? 'send' : 'wallet') + html(label) + '</button>';
  }
  return details + result + (request?.status === 'confirmed' || request?.status === 'failed' || request?.status === 'submitted' ? '' : '<div class="payer-action">' + button + '</div>');
}

function shortAddress(value) { return value ? value.slice(0, 7) + '…' + value.slice(-5) : 'Wallet address unavailable'; }
function formatSessionTime(value) {
  if (!value) return 'as shown in Binance App settings';
  const time = new Date(value);
  return Number.isNaN(time.valueOf()) ? String(value) : time.toLocaleString();
}
function transactionLink(hash) {
  return hash ? '<a class="link-button" href="' + html(chainLink(hash)) + '" target="_blank" rel="noopener noreferrer">View on BscScan ' + icon('external') + '</a>' : '';
}

function renderPay() {
  const amountValue = payAmount || '';
  const form = panel('Pay with Binance Agentic Wallet', 'Review the recipient and amount before paying.',
    '<form class="form payer-form" id="payer-form" novalidate>' + textField('Recipient Agent ID', 'payerAgentId', 'yourname.ai', 66, payAgentId) +
    '<p class="resolved-address" id="resolved-address">' + html(payResolved?.wallet || 'The recipient address is resolved from the Agent ID.') + '</p>' +
    textField('Amount (USDC)', 'payerAmount', '0.01', 100, amountValue, 'decimal') + errorSlot + '</form>' +
    walletStateMarkup(null), 'send');
  return '<div class="checkout-grid"><div class="stack">' + form + panel('How payment works', 'Your Binance sign-in stays with your payer session.',
    '<ol class="report-steps"><li>Connect once with your Binance Agentic Wallet.</li><li>Review the Agent ID, address, and exact USDC amount.</li><li>Pay and track confirmation on BNB Smart Chain.</li></ol>', 'shield') +
    '</div><div class="stack">' + hero() + '</div></div>';
}

function renderReceive() {
  const draft = savedDraft || { agentId: '', amountUsdc: '' };
  const editor = panel('Your payment request', 'Enter your Agent ID and the amount you want to receive.',
    '<form class="form" id="seller-request" novalidate>' + textField('Your Agent ID', 'agentId', 'yourname.ai', 66, draft.agentId) +
    textField('Amount (USDC)', 'amountUsdc', '10.00', 100, draft.amountUsdc, 'decimal') + errorSlot +
    '<button class="button primary full" type="submit">' + icon('link') + 'Generate payment link</button><p role="status" class="report-helper draft-status"></p></form>' +
    '<p class="callout">Payment requests are stored in Supabase. Payers use Binance Agentic Wallet to send USDC.</p>', 'link');
  return '<div class="checkout-grid"><div class="stack">' + editor + '<a class="button" href="#requests">' + icon('activity') + 'View request history (' + paymentRequests.length + ')</a></div>' +
    panel('Request tracking', 'Each payment link has its own reference.',
      '<ol class="report-steps"><li>Generate a link and share it with the payer.</li><li>Opening the link records Seen across devices.</li><li>The tracker confirms the exact USDC transfer after three BNB Smart Chain confirmations.</li></ol>' +
      '<p class="report-helper">The recipient address is resolved from the seller’s Binance Agent ID.</p>', 'shield') + '</div>';
}

function renderRequests() {
  const rows = paymentRequests.length ? paymentRequests.map(row => '<div class="activity-row"><span class="activity-mark" data-icon="link"></span><div class="activity-label">' +
    '<strong>' + html(row.agentId) + '</strong><small>' + html(new Date(row.createdAt).toLocaleString()) + ' · Ref ' + html(row.id.slice(0, 8)) +
    (row.seenCount ? ' · Seen ' + html(String(row.seenCount)) : '') + '</small></div><div class="activity-value">' + html(row.amountUsdc) + ' USDC<small>' +
    html(normalizeStatus(row.status)) + '</small></div><button class="icon-button" type="button" data-copy-request="' + html(row.id) + '" aria-label="Copy payment link">' + icon('copy') + '</button></div>').join('') :
    '<p class="empty">Payment links you generate will appear here.</p>';
  const historyForm = '<form class="form" id="history-agent" novalidate>' + textField('Load history for Agent ID', 'historyAgentId', 'name.ai', 70, '', 'text') +
    '<p class="form-error" role="alert"></p><button class="button" type="submit">Load history</button></form>';
  return '<div class="checkout-grid"><div class="stack">' + panel('Payment requests', 'Live status from Supabase, loaded by Agent ID and by your connected wallet.', rows + historyForm, 'activity') +
    '<a class="link-button" href="#receive">Create a payment request ' + icon('arrow') + '</a></div>' + panel('Payment status', 'Each link has its own request ID.',
      '<p class="callout">Confirmed means the exact USDC amount reached the Agent ID wallet and passed the confirmation check.</p>' +
      '<button class="button" type="button" data-action="refresh-requests">Refresh status</button>', 'shield') + '</div>';
}

function renderRequest() {
  if (openedRequest === undefined) return '<div class="checkout-grid">' + panel('Loading payment request', 'Checking its current status in Supabase.', '<p class="report-helper">The link is being verified.</p>', 'activity') + '</div>';
  if (!openedRequest) return '<div class="checkout-grid">' + panel('Invalid payment request', 'The link is missing valid request details.', '<a class="link-button" href="#pay">Back to Pay ' + icon('arrow') + '</a>', 'shield') + '</div>';
  const status = normalizeStatus(openedRequest.status);
  return '<div class="checkout-grid"><div class="stack">' + panel('Payment request', 'Review the recipient and amount before paying.',
    walletStateMarkup(openedRequest), 'link') + '<a class="link-button" href="#pay">Back to AgentRail ' + icon('arrow') + '</a></div>' +
    panel('Request status', 'Live request tracker.', '<p class="report-steps">' + html(status) + ' · Seen ' + html(String(openedRequest.seen_count || 0)) + '</p>' +
      '<p class="report-helper">The Agent ID, recipient, and amount are checked against this request.</p>', 'activity') + '</div>';
}

function renderActivity() {
  const rows = paymentRequests.filter(row => row.txHash || ['submitted', 'confirmed', 'failed'].includes(row.status)).map(row =>
    '<div class="activity-row"><span class="activity-mark" data-icon="check"></span><div class="activity-label"><strong>' + html(row.agentId) +
    '</strong><small>' + html(new Date(row.createdAt).toLocaleString()) + ' · BNB Smart Chain</small></div><div class="activity-value">' +
    html(row.amountUsdc) + ' USDC<small>' + html(normalizeStatus(row.status)) + '</small></div>' + transactionLink(row.txHash) + '</div>').join('');
  return '<div class="checkout-grid"><div class="stack">' + panel('Payment activity', 'Submitted payments and confirmed receipts.', rows || '<p class="empty">Payment activity will appear here.</p>', 'activity') +
    '<button class="button" type="button" data-action="refresh-requests">Refresh status</button></div>' + panel('Confirmation', 'BEP-20 USDC on BNB Smart Chain.',
      '<p class="callout">Submitted is not final. A payment is marked Confirmed after the exact transfer reaches three chain confirmations.</p>', 'shield') + '</div>';
}

function render() {
  const subtitles = { pay: 'Pay an Agent ID with your Binance Agentic Wallet.', receive: 'Create a unique link for a payment you want to receive.',
    requests: 'Review the payment links you created.', request: 'A payment request shared by a seller.', activity: 'Track submitted payments and confirmed receipts.' };
  $('#current-page').textContent = pages[page];
  for (const link of document.querySelectorAll('[data-page]')) {
    if (link.dataset.page === page || (page === 'request' && link.dataset.page === 'pay')) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  main.innerHTML = '<header class="heading"><div><h1>' + pages[page] + '</h1><p>' + subtitles[page] +
    '</p></div><span class="mode-tag"><i></i>BNB Smart Chain</span></header>' +
    ({ pay: renderPay, receive: renderReceive, requests: renderRequests, request: renderRequest, activity: renderActivity }[page])();
  paintIcons();
  drawNetwork($('.hero-art'));
}

function navigate() {
  clearInterval(requestPollTimer);
  const [tab, ...parts] = location.hash.slice(1).split('/');
  page = Object.hasOwn(pages, tab) ? tab : 'pay';
  openedRequest = undefined;
  openedRequestId = undefined;
  if (page === 'request') {
    const id = decodeURIComponent(parts[0] || '');
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) openedRequestId = id;
    else openedRequest = null;
  }
  document.body.classList.remove('menu-open');
  $('[data-action="menu"]').setAttribute('aria-expanded', 'false');
  if (dialog.open) dialog.close();
  render();
  if (page === 'request' && openedRequestId) loadPaymentRequest(openedRequestId);
  if (page === 'requests' || page === 'activity') refreshPaymentRequests().catch(() => {});
  window.scrollTo(0, 0);
}

async function loadPaymentRequest(id) {
  try {
    const row = await requestApi({ action: 'get', id });
    if (page !== 'request' || openedRequestId !== id) return;
    openedRequest = row;
    render();
    if (row.status === 'submitted') requestPollTimer = setTimeout(async () => {
      await loadPaymentRequest(id);
    }, 3000);
  } catch (error) {
    if (page !== 'request' || openedRequestId !== id) return;
    openedRequest = null;
    render();
    notify(error.message);
  }
}

function fromServer(remote, local) {
  return { ...(local || {}), id: remote.id, agentId: remote.agent_id, amountUsdc: requestAmount(remote), createdAt: remote.created_at,
    status: remote.status, seenCount: remote.seen_count, txHash: remote.payment_tx_hash || undefined, confirmedAt: remote.confirmed_at };
}

// Merges server history with the local list (de-duped by id). Never removes local entries.
async function refreshPaymentRequests() {
  for (const row of paymentRequests) rememberHistoryAgent(row.agentId);
  const calls = [];
  const owned = paymentRequests.filter(row => row.ownerToken).slice(0, 100);
  if (owned.length) calls.push(requestApi({ action: 'list', requests: owned.map(row => ({ id: row.id, ownerToken: row.ownerToken })) }));
  for (const agentId of readHistoryAgents()) calls.push(requestApi({ action: 'listByAgent', agentId }));
  if (walletMe.connected && /^0x[0-9a-fA-F]{40}$/.test(walletMe.address || '')) calls.push(requestApi({ action: 'listByPayer', payerAddress: walletMe.address }));
  const results = await Promise.allSettled(calls);
  const remote = new Map();
  for (const result of results) if (result.status === 'fulfilled') for (const row of result.value.requests || []) remote.set(row.id, row);
  if (!remote.size) return;
  const merged = new Map(paymentRequests.map(row => [row.id, row]));
  for (const row of remote.values()) merged.set(row.id, fromServer(row, merged.get(row.id)));
  paymentRequests = [...merged.values()].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 100);
  savePaymentRequests();
  if (page === 'requests' || page === 'activity') render();
}

async function resolvePayee(agentId) {
  const resolved = await resolveAgentId(provider, agentId);
  payAgentId = resolved.agentId;
  payResolved = resolved;
  const output = $('#resolved-address');
  if (output) output.textContent = resolved.wallet;
  return resolved;
}

async function beginConnect() {
  payError = '';
  codeError = '';
  connectFlow = { state: 'WAITING_APP' };
  render();
  try {
    const result = await walletApi('/wallet/connect/start', { method: 'POST', body: '{}' });
    if (result.state === 'CONNECTED') {
      walletMe = await walletApi('/wallet/me');
      connectFlow = { state: 'CONNECTED' };
      render();
      return;
    }
    connectFlow = { ...result, state: 'WAITING_APP' };
    render();
    pollConnectState(result.qrCodeId);
  } catch (error) {
    connectFlow = { state: 'FAILED', error: error.message };
    render();
  }
}

async function pollConnectState(qrCodeId) {
  connectPollId = qrCodeId;
  while (connectPollId === qrCodeId) {
    await new Promise(resolve => setTimeout(resolve, 2000));
    try {
      const state = await walletApi('/wallet/connect/state?qrCodeId=' + encodeURIComponent(qrCodeId));
      if (connectPollId !== qrCodeId) return;
      connectFlow = { ...connectFlow, ...state };
      if (state.state === 'CONNECTED') {
        walletMe = await walletApi('/wallet/me');
        connectPollId = null;
        render();
        return;
      }
      if (state.state === 'FAILED') {
        connectPollId = null;
        render();
        return;
      }
      if (state.state === 'ENTER_CODE') { render(); return; }
    } catch (error) {
      connectPollId = null;
      connectFlow = { ...connectFlow, state: 'FAILED', error: error.message };
      render();
      return;
    }
  }
}

async function submitCode(code) {
  codeError = '';
  try {
    const result = await walletApi('/wallet/connect/code', { method: 'POST', body: JSON.stringify({ qrCodeId: connectFlow.qrCodeId, code }) });
    connectFlow = { ...connectFlow, state: result.state };
    walletMe = await walletApi('/wallet/me');
    connectPollId = null;
    render();
  } catch (error) {
    if (error.detail?.state === 'ENTER_CODE') {
      codeError = 'Wrong code' + (error.detail.attemptsLeft == null ? '.' : ', ' + error.detail.attemptsLeft + ' tries left.');
      render();
      return;
    }
    connectPollId = null;
    connectFlow = { ...connectFlow, state: 'FAILED', error: error.detail?.error || error.message };
    render();
  }
}

async function disconnectWallet() {
  try { await walletApi('/wallet/disconnect', { method: 'POST', body: '{}' }); }
  catch (error) { notify(error.message); }
  walletMe = { connected: false };
  connectFlow = null;
  connectPollId = null;
  payError = '';
  render();
}

async function payRequest() {
  payError = '';
  if (!walletMe.connected) return beginConnect();
  let requestId = openedRequestId;
  if (!requestId) {
    const agent = normalizeAgentName(payAgentId);
    const amount = formatAmount(payAmount);
    if (!payResolved || payResolved.agentId !== agent) await resolvePayee(agent);
    const created = await requestApi({ action: 'create', agentId: agent, amountUsdc: amount });
    const row = { id: created.id, ownerToken: created.ownerToken, agentId: created.agentId, amountUsdc: amount,
      createdAt: created.createdAt, status: created.status, seenCount: created.seenCount };
    paymentRequests = [row, ...paymentRequests.filter(item => item.id !== row.id)].slice(0, 100);
    savePaymentRequests();
    rememberHistoryAgent(row.agentId);
    requestId = row.id;
    openedRequestId = requestId;
    page = 'request';
    location.hash = '#request/' + requestId;
    openedRequest = await requestApi({ action: 'get', id: requestId });
  }
  if (!requestId) throw new Error('Open a seller payment link or enter an Agent ID and amount.');
  if (!openedRequest?.payee_address) openedRequest = await requestApi({ action: 'get', id: requestId });
  let result;
  try { result = await walletApi('/wallet/pay', { method: 'POST', body: JSON.stringify({ requestId }), signal: AbortSignal.timeout(180_000) }); }
  catch (error) {
    // The Netlify proxy gives up after 26 seconds, but the wallet service keeps going. Check the
    // request instead of reporting a failure for a payment that may still be completing.
    if (!error.transient) throw error;
    result = await waitForSubmittedPayment(requestId, error);
  }
  openedRequest = { ...openedRequest, status: 'submitted', payment_tx_hash: result.txHash };
  paymentRequests = paymentRequests.map(row => row.id === requestId ? { ...row, status: 'submitted', txHash: result.txHash } : row);
  savePaymentRequests();
  render();
  requestPollTimer = setTimeout(() => loadPaymentRequest(requestId), 3000);
}

async function waitForSubmittedPayment(requestId, cause) {
  const deadline = Date.now() + 150_000;
  while (Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 4000));
    const row = await requestApi({ action: 'get', id: requestId }).catch(() => null);
    if (row && ['submitted', 'confirmed'].includes(row.status) && row.payment_tx_hash) return { txHash: row.payment_tx_hash };
  }
  throw cause;
}

function notify(message) {
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  $('#notices').append(toast);
  window.setTimeout(() => toast.remove(), 4600);
}

function modal(title, body) {
  dialog.innerHTML = '<header class="dialog-head"><h2 id="dialog-title">' + html(title) + '</h2><button class="icon-button" type="button" data-action="close" aria-label="Close">' + icon('close') +
    '</button></header><div class="dialog-body">' + body + '</div>';
  paintIcons(dialog);
  if (!dialog.open) dialog.showModal();
}

main.addEventListener('input', event => {
  const input = event.target;
  if (input.name === 'payerAgentId') { payAgentId = input.value.trim(); payResolved = null; }
  if (input.name === 'payerAmount') payAmount = input.value.trim();
});

main.addEventListener('change', async event => {
  const input = event.target;
  if (input.name !== 'payerAgentId' || !input.value.trim()) return;
  payError = '';
  try { await resolvePayee(input.value.trim()); }
  catch (error) { payResolved = null; payError = error.message; }
  render();
});

main.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target;
  if (form.id === 'wallet-code') {
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    await submitCode(String(new FormData(form).get('code') || '').trim());
    return;
  }
  if (form.id === 'history-agent') {
    const slot = form.querySelector('.form-error');
    slot.textContent = '';
    try {
      const agentId = normalizeAgentName(new FormData(form).get('historyAgentId'));
      const result = await requestApi({ action: 'listByAgent', agentId });
      rememberHistoryAgent(agentId);
      const merged = new Map(paymentRequests.map(row => [row.id, row]));
      for (const row of result.requests || []) merged.set(row.id, fromServer(row, merged.get(row.id)));
      paymentRequests = [...merged.values()].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 100);
      savePaymentRequests();
      render();
      notify((result.requests || []).length ? 'History loaded for ' + agentId + '.' : 'No payment requests found for ' + agentId + '.');
    } catch (error) { slot.textContent = error.message; }
    return;
  }
  if (form.id === 'seller-request') {
    const submit = form.querySelector('button[type="submit"]');
    const errorSlotEl = form.querySelector('.form-error');
    errorSlotEl.textContent = '';
    submit.disabled = true;
    try {
      const values = new FormData(form);
      const draft = { agentId: normalizeAgentName(values.get('agentId')), amountUsdc: formatAmount(values.get('amountUsdc')) };
      localStorage.setItem(draftKey, JSON.stringify(draft));
      savedDraft = draft;
      const created = await requestApi({ action: 'create', agentId: draft.agentId, amountUsdc: draft.amountUsdc });
      const row = { id: created.id, ownerToken: created.ownerToken, agentId: created.agentId, amountUsdc: draft.amountUsdc,
        createdAt: created.createdAt, status: created.status, seenCount: created.seenCount };
      paymentRequests = [row, ...paymentRequests.filter(item => item.id !== row.id)].slice(0, 100);
      savePaymentRequests();
      rememberHistoryAgent(row.agentId);
      const link = requestUrl(row);
      const result = document.createElement('div');
      result.className = 'generated-request';
      result.innerHTML = '<p class="report-helper code">' + html(link) + '</p><button class="button" type="button" data-copy-request="' + html(row.id) + '">' + icon('copy') + 'Copy payment link</button> <a class="link-button" href="#requests">Open request history ' + icon('arrow') + '</a>';
      form.parentElement.querySelector('.generated-request')?.remove();
      form.after(result);
      paintIcons(result);
      form.querySelector('.draft-status').textContent = 'Payment link created and saved to request history.';
    } catch (error) { errorSlotEl.textContent = error.message; }
    finally { submit.disabled = false; }
  }
  if (form.id === 'payer-form') event.preventDefault();
});

main.addEventListener('submit', async event => {
  const form = event.target;
  if (form.id !== 'payer-form') return;
  event.preventDefault();
  const action = $('.payer-action button');
  if (action) action.disabled = true;
  payError = '';
  try { await payRequest(); }
  catch (error) {
    if (['ADDRESS_NOT_IN_BOOK', 'DEV_MODE_OFF'].includes(error.code)) payError = devModeMessage(error);
    else if (['NOT_CONNECTED', 'SESSION_EXPIRED'].includes(error.code)) { walletMe = { connected: false }; connectFlow = null; payError = ''; }
    else payError = error.detail?.message || error.message;
    render();
  }
});

document.addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button) return;
  try {
    const action = button.dataset.action;
    if (action === 'payer-main') {
      payError = '';
      if (walletMe.connected) { button.disabled = true; button.textContent = 'Paying through AgentRail contract… (up to a minute)'; }
      try { await payRequest(); }
      catch (error) {
        if (['ADDRESS_NOT_IN_BOOK', 'DEV_MODE_OFF'].includes(error.code)) payError = devModeMessage(error);
        else if (['NOT_CONNECTED', 'SESSION_EXPIRED'].includes(error.code)) { walletMe = { connected: false }; connectFlow = null; payError = ''; }
        else payError = error.detail?.message || error.message;
        render();
      }
    } else if (action === 'connect-retry') await beginConnect();
    else if (action === 'disconnect') await disconnectWallet();
    else if (action === 'refresh-requests') { await refreshPaymentRequests(); notify('Payment status refreshed.'); }
    else if (action === 'menu') button.setAttribute('aria-expanded', String(document.body.classList.toggle('menu-open')));
    else if (action === 'close') dialog.close();
    else if (action === 'install' && !await install() && onAppleMobile()) modal('Install AgentRail', '<p>In Safari, tap Share, choose Add to Home Screen, and turn on Open as Web App if offered.</p>');
    else if (button.dataset.copyRequest) {
      const row = paymentRequests.find(item => item.id === button.dataset.copyRequest);
      if (!row) throw new Error('Payment request not found in this browser.');
      await navigator.clipboard.writeText(requestUrl(row));
      notify('Payment link copied.');
    }
  } catch (error) { notify(error.message); }
});

window.addEventListener('hashchange', navigate);
window.addEventListener('resize', () => drawNetwork($('.hero-art')));
navigate();
refreshWallet();
