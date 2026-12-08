import { address, formatUnits, rpcProvider } from './evm.mjs';
import {
  CHAIN, USDC, checkoutLink, inputAgentName, normalizeAgentName, offerAmount,
  prepareAgentTransfer, prepareCheckout, readWalletBalance, verifyReportReceipt
} from './checkout.mjs';
import { pilot, pilotSeller, sampleOffer } from './pilot.mjs';
import { supabaseConfig } from './supabase-config.mjs';
import { initWebInstall, onAppleMobile } from './mobile.mjs';
import { drawNetwork, paintIcons } from './visuals.mjs';
import { html, icon, tokenIcon } from './views.mjs';

const $ = selector => document.querySelector(selector);
const main = $('#main');
const dialog = $('#dialog');
const install = initWebInstall($('[data-action="install"]'));
const storageKey = 'agentrail-report-receipts-v1';
const draftKey = 'agentrail-seller-draft-v1';
const requestsKey = 'agentrail-payment-requests-v1';
const walletKey = 'agentrail-public-wallet-v1';
const live = Boolean(pilot.checkout && pilot.offers.length);
const offers = live ? pilot.offers : [sampleOffer];
const provider = rpcProvider(CHAIN.rpc);
const PAYMENT_CONFIRMATIONS = 12;
const pages = { pay: 'Pay', 'pay-agent': 'Pay an agent', receive: 'Receive', requests: 'Requests', request: 'Payment request', activity: 'Activity' };
const amountLabel = offer => formatUnits(offer.amount, USDC.decimals) + ' USDC';
const lookup = name => offers.find(offer => offer.agentId === name);
const docs = 'https://web3.binance.com/en/dev-docs/products/agentic-wallet/use-cases/developer-mode';
let page = 'pay';
let selected;
let records = readRecords();
let savedDraft = readDraft();
let paymentRequests = readPaymentRequests();
let openedRequest;
let openedRequestId;
let pendingRequestPayment;
let pendingAgentPayment;
let walletInput = readWalletInput();
let walletBalance = null;
let walletRead = 0;

function readWalletInput() {
  try {
    const input = localStorage.getItem(walletKey);
    return input ? (/^0x/i.test(input) ? address(input) : normalizeAgentName(input)) : '';
  } catch { return ''; }
}

function readDraft() {
  try {
    const draft = JSON.parse(localStorage.getItem(draftKey) || 'null');
    if (draft) return normalizeDraft(draft.agentId, draft.priceUsdc);
  } catch { /* Keep Receive usable with storage disabled or an invalid draft. */ }
  return null;
}

function normalizeDraft(agentId, priceUsdc) {
  return { agentId: normalizeAgentName(agentId), priceUsdc: formatUnits(offerAmount(priceUsdc), USDC.decimals) };
}

function readPaymentRequests() {
  try {
    const items = JSON.parse(localStorage.getItem(requestsKey) || '[]');
    return Array.isArray(items) ? items.filter(row => typeof row.id === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(row.id) &&
      typeof row.ownerToken === 'string' && /^[0-9a-f]{64}$/i.test(row.ownerToken) &&
      typeof row.agentId === 'string' && typeof row.priceUsdc === 'string').slice(0, 100) : [];
  } catch { return []; }
}

function requestUrl(request) {
  return new URL('#request/' + encodeURIComponent(request.id), location.href).href;
}

function savePaymentRequests() {
  try { localStorage.setItem(requestsKey, JSON.stringify(paymentRequests.slice(0, 100))); }
  catch { throw new Error('This browser could not save the request history.'); }
}

async function requestApi(body) {
  if (!supabaseConfig?.url || !supabaseConfig?.publishableKey) throw new Error('The payment request service is not configured yet.');
  const response = await fetch(supabaseConfig.url.replace(/\/$/, '') + '/functions/v1/payment-requests', {
    method: 'POST', headers: { 'content-type': 'application/json', apikey: supabaseConfig.publishableKey },
    body: JSON.stringify(body), signal: AbortSignal.timeout(20_000)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'The payment request service could not complete this action.');
  return result;
}

function viewerId() {
  const key = 'agentrail-payment-viewer-v1';
  try {
    let id = localStorage.getItem(key);
    if (!id) { id = crypto.randomUUID(); localStorage.setItem(key, id); }
    return id;
  } catch { return crypto.randomUUID(); }
}

const requestStatus = status => ({ created: 'Created', seen: 'Seen', pending: 'Payment pending', confirmed: 'Confirmed' }[status] || 'Created');
const requestAmount = row => formatUnits(String(row.amount_atomic ?? row.amountAtomic), USDC.decimals);

async function refreshPaymentRequests() {
  if (!paymentRequests.length) return;
  const result = await requestApi({ action: 'list', requests: paymentRequests.map(row => ({ id: row.id, ownerToken: row.ownerToken })) });
  const byId = new Map(result.requests.map(row => [row.id, row]));
  paymentRequests = paymentRequests.map(row => {
    const remote = byId.get(row.id);
    return remote ? { ...row, status: remote.status, seenCount: remote.seen_count,
      confirmedAt: remote.confirmed_at, txHash: remote.payment_tx_hash } : row;
  });
  savePaymentRequests();
  if (page === 'requests') render();
}

async function loadPaymentRequest(id) {
  try {
    const row = await requestApi({ action: 'get', id, viewerId: viewerId() });
    if (page !== 'request' || openedRequestId !== id) return;
    openedRequest = row;
    render();
  } catch (error) {
    if (page !== 'request' || openedRequestId !== id) return;
    openedRequest = null;
    notify(error.message);
    render();
  }
}

function readRecords() {
  try {
    const items = JSON.parse(localStorage.getItem(storageKey) || '[]');
    return Array.isArray(items) ? items.filter(row => row.checkout === pilot.checkout &&
      typeof row.hash === 'string' && /^0x[0-9a-f]{64}$/.test(row.hash)) : [];
  } catch { return []; }
}

function notify(message) {
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  $('#notices').append(toast);
  window.setTimeout(() => toast.remove(), 4600);
}

function modal(title, body) {
  dialog.innerHTML = '<header class="dialog-head"><h2 id="dialog-title">' + html(title) +
    '</h2><button class="icon-button" type="button" data-action="close" aria-label="Close">' + icon('close') +
    '</button></header><div class="dialog-body">' + body + '</div>';
  paintIcons(dialog);
  if (!dialog.open) dialog.showModal();
}

const textField = (label, name, placeholder, max, value = '', mode = 'text') =>
  '<div><div class="label-row"><label for="' + name + '">' + label + '</label></div>' +
  '<div class="control"><input id="' + name + '" name="' + name + '" maxlength="' + max + '" value="' +
  html(value) + '" placeholder="' + placeholder + '" inputmode="' + mode + '" spellcheck="false" autocapitalize="none" autocomplete="off" required></div></div>';
const primary = (label, glyph) => '<button type="submit" class="button primary full">' + html(label) + icon(glyph) + '</button>';
const errorSlot = '<p class="form-error" role="alert"></p>';
const meta = rows => '<dl class="metadata">' + rows.map(([label, value]) =>
  '<div><dt>' + html(label) + '</dt><dd class="break">' + html(value) + '</dd></div>').join('') + '</dl>';
const chainLink = tx => CHAIN.explorer + '/tx/' + tx;

function panel(title, subtitle, body, glyph = 'wallet') {
  return '<section class="panel pay"><header class="pay-title"><div><h2>' + html(title) + '</h2><p>' +
    html(subtitle) + '</p></div><span class="feature-icon" data-icon="' + glyph + '"></span></header>' + body + '</section>';
}

function hero() {
  return '<section class="panel hero report-hero"><canvas class="hero-art" aria-hidden="true"></canvas>' +
    '<div class="hero-label">' + icon('shield') + 'BNB Smart Chain</div>' +
    '<div class="hero-value">Pay by Agent ID</div>' +
    '<p class="hero-detail">Buy research from an AI agent with BEP-20 USDC.</p>' +
    '<div class="hero-actions"><a class="button primary" href="#pay-agent">' + icon('send') + 'Pay an agent</a>' +
    '<a class="button" href="#receive">' + icon('link') + 'Share a payment link</a></div></section>';
}

function balanceStrip() {
  const showAmount = (value, digits) => {
    if (value == null) return '—';
    const amount = formatUnits(value, digits, 8);
    return amount === '0' && BigInt(value) > 0n ? '&lt;0.00000001' : html(amount);
  };
  const label = walletBalance ? walletBalance.agentId || (walletBalance.wallet.slice(0, 8) + '…' + walletBalance.wallet.slice(-4)) :
    walletInput ? 'Refresh to check this wallet.' : 'Track your public wallet to see funds.';
  return '<section class="panel balance-strip" aria-label="Wallet balance">' +
    '<div class="balance-owner"><h2>Wallet balance</h2><p>' + html(label) + '</p></div>' +
    '<div class="balance-values"><div>' + tokenIcon('USDC', true) + '<span><strong>' +
    showAmount(walletBalance?.usdc, USDC.decimals) + '</strong> USDC</span></div>' +
    '<div>' + icon('bnb') + '<span><strong>' + showAmount(walletBalance?.bnb, 18) + '</strong> BNB <small>gas</small></span></div></div>' +
    '<button class="button small" type="button" data-action="wallet-balance">' + icon('wallet') +
    (walletInput ? 'Refresh or change' : 'Check balance') + '</button></section>';
}

function walletDialog() {
  modal('Check wallet balance', '<form id="watch-wallet" class="form" novalidate>' +
    textField('Your .ai ID or public wallet address', 'walletInput', 'yourname.ai or 0x…', 66,
      walletInput || pilotSeller.agentId) + errorSlot + primary('Check BSC balance', 'wallet') +
    '</form><p class="report-helper">Balance checks use public on-chain data. You approve payments in Binance Wallet.</p>');
}

async function updateWallet(input) {
  const read = ++walletRead;
  const result = await readWalletBalance(provider, input);
  if (read !== walletRead) return false;
  walletBalance = result;
  walletInput = result.agentId || result.wallet;
  const strip = $('.balance-strip');
  if (strip) strip.outerHTML = balanceStrip();
  const sender = $('#direct-pay #buyer');
  if (sender && !sender.value) sender.value = result.wallet;
  paintIcons();
  return true;
}

function directPayPanel() {
  return '<div class="checkout-grid">' + panel('Send USDC by Agent ID', 'Review a direct payment to a Binance .ai holder.',
    '<form class="form" id="direct-pay" novalidate>' +
    textField('Recipient Agent ID', 'recipient', 'recipient.ai', 66) +
    textField('Amount (USDC)', 'priceUsdc', '1.00', 100, '', 'decimal') +
    errorSlot + primary('Connect wallet and review', 'arrow') + '</form>', 'send') +
    panel('Pay with a connected wallet', 'Connect a compatible Binance Web3 Wallet or injected EVM wallet to sign in your wallet app.',
      '<ol class="report-steps"><li>Connect your wallet and switch to BNB Smart Chain.</li><li>Review the resolved Agent ID, amount, and gas estimate.</li><li>Approve the transfer in your wallet, then track its hash on BscScan.</li></ol>' +
      '<p class="report-helper">This connection uses Binance Web3 Wallet or another compatible EVM wallet. Binance Agentic Wallet does not currently expose this browser connection flow.</p>' +
      '<a class="link-button" href="#pay">Browse report offers ' + icon('arrow') + '</a>', 'shield') + '</div>';
}

function injectedWallet() {
  return window.binancew3w?.ethereum || window.ethereum || null;
}

async function connectInjectedWallet(wallet) {
  if (!wallet?.request) throw new Error('No compatible wallet was detected. Open AgentRail in the Binance Web3 Wallet browser or use the Binance Agentic Wallet CLI preview.');
  const accounts = await wallet.request({ method: 'eth_requestAccounts' });
  if (!Array.isArray(accounts) || !accounts[0]) throw new Error('Connect a wallet account to continue.');
  let chainId = await wallet.request({ method: 'eth_chainId' });
  if (String(chainId).toLowerCase() !== CHAIN.hex) {
    try { await wallet.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: CHAIN.hex }] }); }
    catch (error) {
      if (error.code !== 4902) throw error;
      await wallet.request({ method: 'wallet_addEthereumChain', params: [{
        chainId: CHAIN.hex, chainName: CHAIN.chainName,
        nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
        rpcUrls: [CHAIN.rpc], blockExplorerUrls: [CHAIN.explorer]
      }] });
    }
    chainId = await wallet.request({ method: 'eth_chainId' });
  }
  if (String(chainId).toLowerCase() !== CHAIN.hex) throw new Error('Switch your wallet to BNB Smart Chain and try again.');
  return { wallet, account: address(accounts[0]) };
}

async function prepareDirectWalletPayment(values) {
  const connected = await connectInjectedWallet(injectedWallet());
  const prepared = await prepareAgentTransfer(provider, {
    buyer: connected.account, recipient: values.recipient, priceUsdc: values.priceUsdc
  });
  pendingAgentPayment = { prepared, wallet: connected.wallet };
  modal('Review agent payment', meta([
    ['From wallet', prepared.payer], ['Recipient Agent ID', prepared.agentId],
    ['Recipient wallet', prepared.payee], ['Amount', formatUnits(prepared.amount, USDC.decimals) + ' USDC'],
    ['Estimated network fee', formatUnits(prepared.estimatedFeeWei, 18) + ' BNB']
  ]) + '<p>Your wallet will display this USDC transfer for approval. Check the recipient and amount in the wallet before confirming.</p>' +
  '<button class="button primary full" type="button" data-action="send-agent-payment">' + icon('send') + 'Confirm in connected wallet</button>' +
  '<p class="report-helper">AgentRail never receives your private key. Your wallet must approve every transfer.</p>');
}

function featured(offer) {
  const url = checkoutLink(offer.agentId, location.href);
  return '<section class="panel"><header class="panel-head"><div><h2>Available report</h2></div></header>' +
    '<div class="report-card"><span class="activity-mark agents" data-icon="activity"></span><div class="report-desc">' +
    '<h3>' + html(offer.title) + '</h3><p>' + html(offer.agentId) + ' · ' + html(offer.summary) + '</p></div>' +
    '<div class="report-price">' + tokenIcon('USDC', true) + '<b>' + html(amountLabel(offer)) + '</b></div>' +
    '<a class="button small" href="' + html(url.hash) + '">View offer ' + icon('arrow') + '</a></div></section>';
}

function findPanel() {
  return panel('Find a payment offer', 'Enter a seller’s .ai ID or paste an AgentRail link.',
    '<form class="form" id="find" novalidate>' + textField('Agent ID or payment link', 'query', 'atlas.ai', 2048) +
    errorSlot + primary('Review offer', 'arrow') + '</form>' +
    '<div class="report-helper">' + icon('shield') + 'Only sellers who publish an offer appear here.</div>', 'send');
}

function offerPanel(offer) {
  const expires = !offer.demo ? new Date(Number(offer.expiresAt) * 1000).toLocaleString() : 'Sample listing';
  const body = '<p class="report-summary">' + html(offer.summary) + '</p>' + meta([
    ['Agent ID', offer.agentId], ['Amount', amountLabel(offer)], ['Network', 'BNB Smart Chain'],
    ...(!offer.demo ? [['Recipient', offer.payee]] : []), ['Expiry', expires]
  ]) + '<p class="report-helper">' + html(offer.delivery) + '</p>' +
    (offer.demo ? '<div class="callout">This sample shows the review flow. Live payments open after the pilot deployment and seller verification.</div>' :
    '<form class="form" id="prepare" novalidate>' + textField('Buyer’s public Agentic Wallet address', 'buyer', '0x…', 42) +
    errorSlot + primary('Prepare Binance Wallet preview', 'arrow') + '</form><p class="report-helper">Run the preview on your local Binance Agentic Wallet CLI. Review and confirm each transaction there.</p>');
  return panel(offer.title, 'Report payment', body, 'send');
}

function renderPay() {
  if (selected) {
    const offer = lookup(selected);
    if (offer) return '<div class="checkout-grid"><div class="stack">' + offerPanel(offer) +
      (!offer.demo ? receiptPanel(offer) : '') + '</div>' + panel('Payment steps', 'Your on-chain receipt confirms the report purchase.',
      '<ol class="report-steps"><li>Review the offer and the seller’s Agent ID.</li><li>Preview and confirm in Binance Agentic Wallet.</li><li>Verify the transaction hash to get your receipt.</li></ol>' +
      '<a class="link-button" href="#pay">Find another offer ' + icon('arrow') + '</a>', 'shield') + '</div>';
    return '<div class="checkout-grid">' + findPanel() + panel('Offer unavailable', 'Only sellers with a published report can receive payments here.',
      '<p class="callout">Check the exact .ai ID or ask the seller for their current payment link.</p>', 'search') + '</div>';
  }
  return '<div class="checkout-grid"><div class="stack">' + hero() + featured(offers[0]) + '</div><div class="stack">' +
    findPanel() + panel('Track a payment', 'Turn a Binance Wallet transaction hash into a verified report receipt.',
    '<a class="button" href="#activity">Open activity ' + icon('arrow') + '</a>', 'activity') + '</div></div>';
}

function renderReceive() {
  const draft = savedDraft || { agentId: '', priceUsdc: '' };
  const editor = panel('Your payment request', 'Enter your Agent ID and the amount you want to receive.',
    '<form class="form" id="seller-request" novalidate>' +
    textField('Your Agent ID', 'agentId', 'yourname.ai', 66, draft.agentId) +
    textField('Amount (USDC)', 'priceUsdc', '10.00', 100, draft.priceUsdc, 'decimal') + errorSlot +
    '<button class="button primary" type="submit">' + icon('link') + 'Generate payment link</button>' +
    '<p role="status" class="report-helper draft-status"></p></form>' +
    '<p class="callout">Request links are stored in Supabase. Buyers can pay from a connected BSC wallet or prepare a Binance Agentic Wallet CLI transfer. Confirmed appears after the exact USDC transfer is verified on chain.</p>', 'link');
  return '<div class="checkout-grid"><div class="stack">' + editor +
    '<a class="button" href="#requests">' + icon('activity') + 'View request history (' + paymentRequests.length + ')</a></div>' +
    panel('Request tracking', 'Each request has a unique reference.',
      '<ol class="report-steps"><li>Generate the link and send it to your payer.</li><li>Opening the link records Seen across devices.</li><li>Payment status updates when a matching BNB Smart Chain USDC transfer reaches the seller’s Agent ID wallet.</li></ol>' +
      '<p class="report-helper">The link fixes the Agent ID and price. The seller’s wallet is resolved from the Binance Agent ID registry.</p>', 'shield') + '</div>';
}

function renderRequests() {
  const rows = paymentRequests.length ? paymentRequests.map(row => '<div class="activity-row"><span class="activity-mark" data-icon="link"></span><div class="activity-label">' +
    '<strong>' + html(row.agentId) + '</strong><small>' + html(new Date(row.createdAt).toLocaleString()) + ' · Ref ' + html(row.id.slice(0, 8)) +
    (row.seenCount ? ' · Seen ' + html(String(row.seenCount)) : '') + '</small></div>' +
    '<div class="activity-value">' + html(row.priceUsdc) + ' USDC<small>' + html(requestStatus(row.status)) + '</small></div>' +
    '<button class="icon-button" type="button" data-copy-request="' + html(row.id) + '" aria-label="Copy payment link">' + icon('copy') + '</button></div>').join('') :
    '<p class="empty">Payment links you generate will appear here.</p>';
  return '<div class="checkout-grid"><div class="stack">' + panel('Payment requests', 'Live status from Supabase; links created in this browser.', rows, 'activity') +
    '<a class="link-button" href="#receive">Create a payment request ' + icon('arrow') + '</a></div>' +
    panel('Payment status', 'Each link has its own request ID.',
      '<p class="callout">Seen counts distinct browsers that opened the link. Confirmed requires a successful USDC transfer to the wallet resolved for that Agent ID. The same transaction cannot confirm two requests.</p>' +
      '<button class="button" type="button" data-action="refresh-requests">Refresh status</button>', 'shield') + '</div>';
}

function renderRequest() {
  if (openedRequest === undefined) return '<div class="checkout-grid">' + panel('Loading request', 'Checking its current status in Supabase.',
    '<p class="report-helper">The link is being verified.</p>', 'activity') + '</div>';
  if (!openedRequest) return '<div class="checkout-grid">' + panel('Invalid payment request', 'The link is missing valid request details.',
    '<a class="link-button" href="#receive">Create a request ' + icon('arrow') + '</a>', 'shield') + '</div>';
  const amount = requestAmount(openedRequest);
  const isConfirmed = openedRequest.status === 'confirmed';
  const isPending = openedRequest.status === 'pending';
  const walletPay = !isConfirmed && !isPending && window.ethereum ?
    '<button class="button primary full" type="button" data-action="pay-request">' + icon('wallet') + 'Connect wallet and pay</button>' : '';
  const cliPay = !isConfirmed && !isPending ? '<form class="form" id="request-cli" novalidate>' +
    textField('Your public Agentic Wallet address', 'buyer', '0x…', 42) + errorSlot + primary('Prepare Binance Wallet payment', 'arrow') +
    '<p class="report-helper">Use the preview with the official Binance Agentic Wallet CLI, review it, and confirm it in Binance Wallet.</p></form>' : '';
  const paymentForm = isConfirmed ? '<p class="callout">Payment confirmed on BNB Smart Chain.</p>' : isPending ?
    '<p class="callout">A matching transfer is on chain and awaiting ' + PAYMENT_CONFIRMATIONS + ' confirmations.</p>' :
    walletPay + cliPay;
  const confirmation = isConfirmed ? '' : '<form class="form" id="request-confirm" novalidate>' +
    textField('Transaction hash', 'transaction', '0x…', 66) + errorSlot + primary(isPending ? 'Refresh confirmation' : 'Verify payment', 'check') + '</form>';
  const txLink = openedRequest.payment_tx_hash ? '<a class="link-button" href="' + html(chainLink(openedRequest.payment_tx_hash)) + '" target="_blank" rel="noopener noreferrer">View transaction on BscScan ' + icon('external') + '</a>' : '';
  return '<div class="checkout-grid"><div class="stack">' + panel('Payment request', 'Review the recipient and amount before paying.',
    meta([['Agent ID', openedRequest.agent_id], ['Amount', amount + ' USDC'], ['Recipient wallet', openedRequest.payee_address], ['Request reference', openedRequest.id]]) +
    '<div class="form">' + paymentForm + '</div>' + txLink + confirmation, 'link') +
    '<a class="link-button" href="#pay">Back to AgentRail ' + icon('arrow') + '</a></div>' +
    panel('Request status', 'Live request tracker.',
      '<p class="report-steps">' + html(requestStatus(openedRequest.status)) + ' · Seen ' + html(String(openedRequest.seen_count)) + '</p>' +
      '<p class="report-helper">The recipient and amount were checked against the request. The payment is verified from the BSC USDC transfer log.</p>', 'activity') + '</div>';
}

function receiptPanel(offer) {
  return panel('Verify payment', 'Paste the confirmed checkout transaction hash from Binance Agentic Wallet.',
    '<form id="verify" class="form" novalidate>' +
    (!offer ? textField('Seller’s .ai Agent ID', 'seller', 'atlas.ai', 66) : '') +
    textField('Buyer’s public wallet address', 'buyer', '0x…', 42) + textField('Transaction hash', 'transaction', '0x…', 66) +
    errorSlot + primary('Verify receipt', 'check') + '</form>', 'shield');
}

function renderActivity() {
  const list = records.length ? records.map(row => '<div class="activity-row"><span class="activity-mark" data-icon="check"></span><div class="activity-label">' +
    '<strong>' + html(row.title) + '</strong><small>' + html(row.agentId) + ' · BNB Smart Chain</small></div>' +
    '<div class="activity-value">' + html(amountLabel(row)) + '<small>Paid</small></div><a class="icon-button" href="' + chainLink(row.hash) +
    '" target="_blank" rel="noopener noreferrer" aria-label="View on BscScan">' + icon('external') + '</a>' +
    '<button class="icon-button" type="button" data-receipt="' + row.hash + '" aria-label="Copy receipt">' + icon('copy') + '</button></div>').join('') :
    '<p class="empty">Verified payments will appear here.</p>';
  return '<div class="checkout-grid">' + panel('Payment history', 'Receipts saved on this device.', list, 'activity') +
    (live ? receiptPanel() : panel('Receipt verification', 'Available when the live pilot opens.',
      '<p class="callout">AgentRail checks the checkout event and the exact USDC transfer before marking an offer paid.</p>', 'shield')) + '</div>';
}

function render() {
  const subtitle = { pay: 'Send USDC to a .ai Agent ID or review a report offer.',
    'pay-agent': 'Pay another Binance Agent ID holder on BNB Smart Chain.',
    receive: 'Create a unique link for a payment you want to receive.', requests: 'Review links created in this browser.',
    request: 'A request link shared by a seller.', activity: 'Verify and share BNB Smart Chain report receipts.' };
  $('#current-page').textContent = pages[page];
  for (const link of document.querySelectorAll('[data-page]')) {
    if (link.dataset.page === page || (page === 'pay-agent' && link.dataset.page === 'pay')) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  main.innerHTML = '<header class="heading"><div><h1>' + pages[page] + '</h1><p>' + subtitle[page] +
    '</p></div><span class="mode-tag"><i></i>' + (page === 'pay-agent' ? 'Payment review' : live ? 'Mainnet pilot' : 'Report preview') + '</span></header>' +
    (page === 'pay' || page === 'pay-agent' ? balanceStrip() : '') +
    ({ pay: renderPay, 'pay-agent': directPayPanel, receive: renderReceive, requests: renderRequests, request: renderRequest, activity: renderActivity }[page])();
  paintIcons();
  drawNetwork($('.hero-art'));
}

function navigate() {
  const [tab, ...parts] = location.hash.slice(1).split('/');
  page = Object.hasOwn(pages, tab) ? tab : 'pay';
  selected = undefined;
  openedRequest = undefined;
  openedRequestId = undefined;
  if (page === 'pay' && parts[0]) {
    try { selected = normalizeAgentName(parts[0]); } catch { notify('Enter a valid .ai Agent ID.'); }
  }
  if (page === 'request') {
    try {
      const id = decodeURIComponent(parts[0] || '');
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) throw new Error();
      openedRequestId = id;
    } catch { openedRequest = null; }
  }
  document.body.classList.remove('menu-open');
  $('[data-action="menu"]').setAttribute('aria-expanded', 'false');
  if (dialog.open) dialog.close();
  render();
  if (page === 'request' && openedRequestId) loadPaymentRequest(openedRequestId);
  if (page === 'requests') refreshPaymentRequests().catch(error => notify(error.message));
  window.scrollTo(0, 0);
}

function showPrepared(prepared) {
  const { step, preview } = prepared;
  const heading = { reset: 'Reset prior USDC allowance', approve: 'Approve exact USDC amount',
    pay: 'Confirm report payment', transfer: 'Review agent payment' };
  const next = {
    reset: 'After the zero allowance confirms, prepare the checkout again to get the exact approval preview.',
    approve: 'After the approval confirms, prepare the checkout again to get the payment preview.',
    pay: 'After payment confirms, return with the transaction hash to verify the receipt.',
    transfer: 'After confirming in Binance Wallet, use the transaction hash to check the transfer on BscScan.'
  };
  modal(heading[step], meta([['From', prepared.payer], ['Recipient Agent ID', prepared.agentId],
    ['Recipient wallet', prepared.payee], ['Payment amount', amountLabel(prepared)],
    ['Estimated gas for this step', formatUnits(prepared.estimatedFeeWei, 18) + ' BNB']]) +
    '<p>Run this preview in your official local Binance Agentic Wallet CLI. Review its result and confirm that step there.</p>' +
    '<textarea id="preview-command" class="approval-command" readonly aria-label="Binance preview command">' + html(preview.join(' ')) + '</textarea>' +
    '<button class="button primary" type="button" data-action="copy-command">' + icon('copy') + 'Copy preview command</button>' +
    '<p class="callout">' + html(next[step]) + '</p><a class="link-button" href="' + docs + '" target="_blank" rel="noopener noreferrer">Binance CLI instructions ' + icon('external') + '</a>');
}

function showRequestPrepared(prepared) {
  pendingRequestPayment = { id: openedRequest.id, prepared, wallet: null };
  modal('Review payment request', meta([
    ['Request', openedRequest.id], ['Recipient Agent ID', openedRequest.agent_id],
    ['Recipient wallet', openedRequest.payee_address], ['Amount', requestAmount(openedRequest) + ' USDC'],
    ['Buyer wallet', prepared.payer], ['Estimated gas', formatUnits(prepared.estimatedFeeWei, 18) + ' BNB']
  ]) + '<p>Run this preview with the official Binance Agentic Wallet CLI. Review its parsed transfer, then confirm it in Binance Wallet.</p>' +
    '<textarea id="preview-command" class="approval-command" readonly aria-label="Binance payment preview command">' + html(prepared.preview.join(' ')) + '</textarea>' +
    '<button class="button primary" type="button" data-action="copy-command">' + icon('copy') + 'Copy preview command</button>' +
    '<p class="callout">After the CLI reports a transaction hash, paste it into this request to verify payment.</p>' +
    '<a class="link-button" href="' + docs + '" target="_blank" rel="noopener noreferrer">Binance CLI instructions ' + icon('external') + '</a>');
}

async function prepareConnectedRequestPayment() {
  const { wallet, account } = await connectInjectedWallet(injectedWallet());
  const prepared = await prepareAgentTransfer(provider, {
    buyer: account, recipient: openedRequest.agent_id, priceUsdc: requestAmount(openedRequest)
  });
  pendingRequestPayment = { id: openedRequest.id, prepared, wallet };
  modal('Confirm transfer in your wallet', meta([
    ['Request', openedRequest.id], ['Recipient Agent ID', openedRequest.agent_id],
    ['Recipient wallet', prepared.payee], ['Amount', requestAmount(openedRequest) + ' USDC'],
    ['From wallet', prepared.payer], ['Estimated gas', formatUnits(prepared.estimatedFeeWei, 18) + ' BNB']
  ]) + '<p>Your wallet will show the USDC transfer. Review the recipient and amount, then approve it in the wallet.</p>' +
    '<button class="button primary full" type="button" data-action="send-request-payment">' + icon('send') + 'Open wallet confirmation</button>' +
    '<p class="report-helper">AgentRail never receives your private key. Each transfer needs a separate wallet approval.</p>');
}

async function monitorRequestPayment(id, txHash) {
  for (let attempt = 0; attempt < 24; attempt++) {
    try {
      const result = await requestApi({ action: 'confirm', id, txHash });
      if (result.status === 'confirmed' || result.status === 'pending') {
        const row = await requestApi({ action: 'get', id, viewerId: viewerId() });
        if (page === 'request' && openedRequestId === id) {
          openedRequest = row;
          render();
        }
        if (result.status === 'confirmed') { notify('Payment confirmed on BNB Smart Chain.'); return; }
      }
    } catch (error) {
      if (!/not confirmed on BNB Smart Chain yet/i.test(error.message)) throw error;
    }
    await new Promise(resolve => window.setTimeout(resolve, 4000));
  }
  notify('Transaction submitted. Return to this request and verify it again after more BNB Smart Chain confirmations.');
}

main.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target;
  const values = new FormData(form);
  const button = event.submitter || form.querySelector('button[type="submit"]');
  const message = form.querySelector('.form-error');
  if (!button || button.disabled) return;
  if (message) message.textContent = '';
  button.disabled = true;
  try {
    if (form.id === 'seller-request') {
      const draft = normalizeDraft(values.get('agentId'), values.get('priceUsdc'));
      const status = form.querySelector('.draft-status');
      try {
        localStorage.setItem(draftKey, JSON.stringify(draft));
      } catch {
        throw new Error('This browser could not save the request details.');
      }
      savedDraft = draft;
      const created = await requestApi({ action: 'create', agentId: draft.agentId, amountUsdc: draft.priceUsdc });
      const request = { ...draft, id: created.id, ownerToken: created.ownerToken,
        createdAt: created.createdAt, status: created.status, seenCount: created.seenCount };
      paymentRequests = [request, ...paymentRequests.filter(row => row.id !== request.id)].slice(0, 100);
      let saved = true;
      try { savePaymentRequests(); } catch { saved = false; }
      form.elements.priceUsdc.value = draft.priceUsdc;
      form.elements.agentId.value = draft.agentId;
      status.textContent = saved ? 'Payment link created and added to Supabase.' : 'Payment link created, but browser storage is unavailable for this device’s request history.';
      const link = requestUrl(request);
      $('#share-target').dataset.copy = link;
      if (form.isConnected) {
        const result = document.createElement('div');
        result.className = 'generated-request';
        result.innerHTML = '<p class="report-helper code">' + html(link) + '</p><button class="button" type="button" data-copy-request="' + request.id + '">' + icon('copy') + 'Copy payment link</button> <a class="link-button" href="#requests">Open request history ' + icon('arrow') + '</a>';
        form.parentElement.querySelector('.generated-request')?.remove();
        form.after(result);
        paintIcons(result);
      }
      return;
    }
    if (form.id === 'find') {
      const name = inputAgentName(values.get('query'), location.href);
      if (!lookup(name)) throw new Error('There is no published report for ' + name + '.');
      const next = checkoutLink(name, location.href).hash;
      if (location.hash === next) navigate();
      else location.hash = next;
      return;
    }
    if (form.id === 'direct-pay') {
      await prepareDirectWalletPayment({ recipient: values.get('recipient'), priceUsdc: values.get('priceUsdc') });
      return;
    }
    if (form.id === 'request-cli') {
      if (!openedRequest) throw new Error('Payment request details are unavailable.');
      const prepared = await prepareAgentTransfer(provider, {
        buyer: String(values.get('buyer') ?? '').trim(),
        recipient: openedRequest.agent_id,
        priceUsdc: requestAmount(openedRequest)
      });
      if (form.isConnected) showRequestPrepared(prepared);
      return;
    }
    if (form.id === 'request-confirm') {
      if (!openedRequest) throw new Error('Payment request details are unavailable.');
      const result = await requestApi({ action: 'confirm', id: openedRequest.id,
        txHash: String(values.get('transaction') ?? '').trim() });
      if (result.status === 'awaiting_receipt') {
        notify('Transaction submitted; waiting for its BNB Smart Chain receipt.');
        return;
      }
      openedRequest = await requestApi({ action: 'get', id: openedRequest.id, viewerId: viewerId() });
      if (form.isConnected) {
        notify(result.status === 'confirmed' ? 'Payment confirmed on BNB Smart Chain.' : 'Payment detected; awaiting final confirmations.');
        render();
      }
      return;
    }
    if (!live) throw new Error('Live checkout is unavailable in preview mode.');
    const buyer = address(String(values.get('buyer') ?? '').trim());
    const offer = lookup(selected || normalizeAgentName(values.get('seller')));
    if (!offer) throw new Error('Choose a published report.');
    if (form.id === 'prepare') {
      const prepared = await prepareCheckout(provider, pilot.checkout, offer, buyer);
      if (form.isConnected) showPrepared(prepared);
    } else if (form.id === 'verify') {
      const receipt = await verifyReportReceipt(provider, pilot.checkout, offer, String(values.get('transaction') ?? '').trim(), buyer);
      records = [receipt, ...records.filter(row => row.hash !== receipt.hash)];
      try { localStorage.setItem(storageKey, JSON.stringify(records)); } catch { /* Receipts still work for this session. */ }
      if (form.isConnected) {
        notify('Payment verified.');
        if (location.hash === '#activity') render();
        else location.hash = '#activity';
      }
    }
  } catch (error) {
    if (message) message.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

dialog.addEventListener('submit', async event => {
  const form = event.target;
  if (form.id !== 'watch-wallet') return;
  event.preventDefault();
  const button = event.submitter || form.querySelector('button[type="submit"]');
  if (button.disabled) return;
  const message = form.querySelector('.form-error');
  message.textContent = '';
  button.disabled = true;
  try {
    if (!await updateWallet(String(new FormData(form).get('walletInput') ?? '').trim())) return;
    try { localStorage.setItem(walletKey, walletInput); } catch { /* The balance still works for this session. */ }
    if (form.isConnected && dialog.open) dialog.close();
    notify('BSC wallet balance updated.');
  } catch (error) {
    if (form.isConnected && dialog.open) message.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

document.addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button) return;
  try {
    const { action, receipt } = button.dataset;
    if (action === 'pay-request') {
      await prepareConnectedRequestPayment();
    } else if (action === 'send-agent-payment') {
      if (!pendingAgentPayment?.wallet?.request || !pendingAgentPayment.prepared) throw new Error('Connect your wallet and prepare the payment again.');
      const txHash = await pendingAgentPayment.wallet.request({ method: 'eth_sendTransaction', params: [pendingAgentPayment.prepared.transaction] });
      if (typeof txHash !== 'string' || !/^0x[0-9a-f]{64}$/i.test(txHash)) throw new Error('The wallet did not return a valid transaction hash.');
      pendingAgentPayment = null;
      const transferHash = txHash;
      modal('Transfer submitted', '<p>Your wallet submitted the USDC transfer.</p>' +
        '<p class="report-helper">Transaction hash: <span class="code">' + html(transferHash) + '</span></p>' +
        '<a class="button primary" href="' + html(chainLink(transferHash)) + '" target="_blank" rel="noopener noreferrer">View on BscScan ' + icon('external') + '</a>' +
        '<p class="report-helper">Wait for the transaction to confirm on BNB Smart Chain before treating the payment as complete.</p>');
    } else if (action === 'send-request-payment') {
      if (!pendingRequestPayment?.wallet || !pendingRequestPayment.prepared) throw new Error('Prepare the request payment again.');
      const id = pendingRequestPayment.id;
      const txHash = await pendingRequestPayment.wallet.request({ method: 'eth_sendTransaction', params: [pendingRequestPayment.prepared.transaction] });
      if (typeof txHash !== 'string' || !/^0x[0-9a-f]{64}$/i.test(txHash)) throw new Error('The wallet did not return a valid transaction hash.');
      pendingRequestPayment = null;
      if (dialog.open) dialog.close();
      if (page === 'request' && openedRequestId === id && openedRequest) {
        openedRequest = { ...openedRequest, status: 'pending', payment_tx_hash: txHash };
        render();
      }
      notify('Transfer submitted. Waiting for its on-chain receipt.');
      await monitorRequestPayment(id, txHash);
    } else if (action === 'refresh-requests') {
      await refreshPaymentRequests();
      notify('Request status refreshed.');
    } else if (button.dataset.copyRequest) {
      const request = paymentRequests.find(row => row.id === button.dataset.copyRequest);
      if (!request) throw new Error('Payment request not found in this browser.');
      await navigator.clipboard.writeText(requestUrl(request));
      notify('Payment link copied.');
    } else if (receipt) {
      const row = records.find(record => record.hash === receipt);
      if (row) {
        await navigator.clipboard.writeText(row.title + '\n' + row.agentId + ' · ' + amountLabel(row) + '\n' + chainLink(row.hash));
        notify('Verified receipt copied.');
      }
    } else if (action === 'close') dialog.close();
    else if (action === 'wallet-balance') walletDialog();
    else if (action === 'menu') button.setAttribute('aria-expanded', String(document.body.classList.toggle('menu-open')));
    else if (action === 'share' || action === 'copy-command') {
      const value = action === 'copy-command' ? $('#preview-command').value : $('#share-target').dataset.copy;
      await navigator.clipboard.writeText(value);
      notify(action === 'copy-command' ? 'Preview command copied.' : 'Payment link copied.');
    } else if (action === 'install' && !await install() && onAppleMobile()) {
      modal('Install AgentRail', '<p>In Safari, tap Share, choose Add to Home Screen, and turn on Open as Web App if offered.</p>');
    }
  } catch (error) { notify(error.message); }
});

window.addEventListener('hashchange', navigate);
window.addEventListener('resize', () => drawNetwork($('.hero-art')));
navigate();
if (walletInput) updateWallet(walletInput).catch(() => {});
