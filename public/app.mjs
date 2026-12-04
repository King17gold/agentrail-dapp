import { address, formatUnits, rpcProvider } from './evm.mjs';
import {
  CHAIN, USDC, checkoutLink, inputAgentName, normalizeAgentName, offerAmount,
  prepareAgentTransfer, prepareCheckout, readWalletBalance, verifyReportReceipt
} from './checkout.mjs';
import { pilot, pilotSeller, sampleOffer } from './pilot.mjs';
import { initWebInstall, onAppleMobile } from './mobile.mjs';
import { drawNetwork, paintIcons } from './visuals.mjs';
import { html, icon, tokenIcon } from './views.mjs';

const $ = selector => document.querySelector(selector);
const main = $('#main');
const dialog = $('#dialog');
const install = initWebInstall($('[data-action="install"]'));
const storageKey = 'agentrail-report-receipts-v1';
const draftKey = 'agentrail-seller-draft-v1';
const walletKey = 'agentrail-public-wallet-v1';
const live = Boolean(pilot.checkout && pilot.offers.length);
const offers = live ? pilot.offers : [sampleOffer];
const provider = rpcProvider(CHAIN.rpc);
const pages = { pay: 'Pay', 'pay-agent': 'Pay an agent', receive: 'Receive', activity: 'Activity' };
const amountLabel = offer => formatUnits(offer.amount, USDC.decimals) + ' USDC';
const lookup = name => offers.find(offer => offer.agentId === name);
const docs = 'https://web3.binance.com/en/dev-docs/products/agentic-wallet/use-cases/developer-mode';
let page = 'pay';
let selected;
let records = readRecords();
let savedDraft = readDraft();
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

function downloadSellerDraft(draft) {
  const published = live ? lookup(draft.agentId) : null;
  const seller = published || (draft.agentId === pilotSeller.agentId ? pilotSeller : {});
  const file = {
    ...draft,
    payee: seller.payee || 'PUBLIC_SELLER_AGENTIC_WALLET_ADDRESS',
    mintTx: seller.mintTx || 'PUBLIC_BINANCE_AGENT_ID_CLAIM_TRANSACTION_HASH',
    title: seller.title || sampleOffer.title,
    summary: seller.summary || sampleOffer.summary,
    delivery: seller.delivery || 'Agree on a private delivery channel with the seller before paying.',
    expiresAt: String(Math.floor(Date.now() / 1000) + 7 * 86400)
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2) + '\n'], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'seller.json';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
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
    textField('Your public Agentic Wallet address', 'buyer', '0x…', 42, walletBalance?.wallet || (/^0x/i.test(walletInput) ? walletInput : '')) +
    errorSlot + primary('Review agent payment', 'arrow') + '</form>', 'send') +
    panel('Pay with Binance Wallet', 'AgentRail checks the recipient, USDC balance, and estimated BNB gas.',
      '<ol class="report-steps"><li>Review the recipient and payment amount.</li><li>Run the preview in the official Binance Agentic Wallet CLI.</li><li>Confirm there and track the resulting hash on BscScan.</li></ol>' +
      '<a class="link-button" href="#pay">Browse report offers ' + icon('arrow') + '</a>', 'shield') + '</div>';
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
  const offer = offers[0];
  const draft = savedDraft || { agentId: live ? offer.agentId : pilotSeller.agentId, priceUsdc: formatUnits(offer.amount, USDC.decimals) };
  const link = checkoutLink(offer.agentId, location.href).href;
  $('#share-target').dataset.copy = link;
  const editor = panel('Your offer draft', 'Set your price in USDC and save it for next time.',
    '<form class="form" id="seller-draft" novalidate>' +
    textField('Seller Agent ID', 'agentId', 'yourname.ai', 66, draft.agentId) +
    textField('Price (USDC)', 'priceUsdc', '1.00', 100, draft.priceUsdc, 'decimal') + errorSlot +
    '<div class="offer-editor-actions"><button class="button primary" type="submit" value="save">' + icon('check') + 'Save draft</button>' +
    '<button class="button" type="submit" value="download">' + icon('copy') + 'Download seller draft</button></div>' +
    '<p role="status" class="report-helper draft-status">' + (savedDraft ? 'Saved on this device.' : '') + '</p></form>' +
    '<p class="report-helper">A new signature and publication apply your price to live checkout.</p>', 'wallet');
  return '<div class="checkout-grid"><div class="stack">' + editor + panel(live ? 'Your published report link' : 'Sample report link',
     live ? 'Share the published offer with buyers.' : 'Try sharing the sample checkout before the pilot opens.',
     meta([['Agent ID', offer.agentId], ['Report', offer.title], ['Price', amountLabel(offer)]]) +
     '<p class="report-helper code">' + html(link) + '</p>' +
     '<button class="button primary" type="button" data-action="share">' + icon('copy') + 'Copy ' +
     (live ? 'payment' : 'sample') + ' link</button>', 'link') + '</div>' +
     panel('Publish a report', 'The pilot uses your existing Binance .ai ID.',
       '<ol class="report-steps"><li>Confirm your .ai name and public mint receipt.</li><li>Sign the report offer in Binance Agentic Wallet.</li><li>Share the published checkout and agree on delivery.</li></ol>' +
       '<a class="link-button" href="' + docs + '" target="_blank" rel="noopener noreferrer">Binance Wallet setup ' + icon('external') + '</a>', 'agents') + '</div>';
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
    receive: 'Set your price or share an offer with your buyers.', activity: 'Verify and share BNB Smart Chain report receipts.' };
  $('#current-page').textContent = pages[page];
  for (const link of document.querySelectorAll('[data-page]')) {
    if (link.dataset.page === page || (page === 'pay-agent' && link.dataset.page === 'pay')) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  main.innerHTML = '<header class="heading"><div><h1>' + pages[page] + '</h1><p>' + subtitle[page] +
    '</p></div><span class="mode-tag"><i></i>' + (page === 'pay-agent' ? 'Payment review' : live ? 'Mainnet pilot' : 'Report preview') + '</span></header>' +
    (page === 'pay' || page === 'pay-agent' ? balanceStrip() : '') +
    ({ pay: renderPay, 'pay-agent': directPayPanel, receive: renderReceive, activity: renderActivity }[page])();
  paintIcons();
  drawNetwork($('.hero-art'));
}

function navigate() {
  const [tab, name] = location.hash.slice(1).split('/');
  page = Object.hasOwn(pages, tab) ? tab : 'pay';
  selected = undefined;
  if (page === 'pay' && name) {
    try { selected = normalizeAgentName(name); } catch { notify('Enter a valid .ai Agent ID.'); }
  }
  document.body.classList.remove('menu-open');
  $('[data-action="menu"]').setAttribute('aria-expanded', 'false');
  if (dialog.open) dialog.close();
  render();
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
    if (form.id === 'seller-draft') {
      const draft = normalizeDraft(values.get('agentId'), values.get('priceUsdc'));
      const download = button.value === 'download';
      const status = form.querySelector('.draft-status');
      let persisted = false;
      try {
        localStorage.setItem(draftKey, JSON.stringify(draft));
        persisted = true;
      } catch {
        if (!download) throw new Error('This browser could not save the draft. Download a copy to keep it.');
      }
      if (persisted) savedDraft = draft;
      form.elements.priceUsdc.value = draft.priceUsdc;
      form.elements.agentId.value = draft.agentId;
      if (download) downloadSellerDraft(draft);
      status.textContent = persisted ? 'Saved on this device.' : 'Seller draft downloaded.';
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
      const prepared = await prepareAgentTransfer(provider, {
        buyer: String(values.get('buyer') ?? '').trim(),
        recipient: values.get('recipient'),
        priceUsdc: values.get('priceUsdc')
      });
      if (form.isConnected) showPrepared(prepared);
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
    if (receipt) {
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
