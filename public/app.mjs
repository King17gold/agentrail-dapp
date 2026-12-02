import { address, formatUnits, rpcProvider } from './evm.mjs';
import {
  CHAIN, USDC, checkoutLink, inputAgentName, normalizeAgentName, prepareCheckout, verifyReportReceipt
} from './checkout.mjs';
import { pilot, sampleOffer } from './pilot.mjs';
import { initWebInstall, onAppleMobile } from './mobile.mjs';
import { drawNetwork, paintIcons } from './visuals.mjs';
import { html, icon, tokenIcon } from './views.mjs';

const $ = selector => document.querySelector(selector);
const main = $('#main');
const dialog = $('#dialog');
const install = initWebInstall($('[data-action="install"]'));
const storageKey = 'agentrail-report-receipts-v1';
const live = Boolean(pilot.checkout && pilot.offers.length);
const offers = live ? pilot.offers : [sampleOffer];
const provider = rpcProvider(CHAIN.rpc);
const pages = { pay: 'Pay', receive: 'Receive', activity: 'Activity' };
const amountLabel = offer => formatUnits(offer.amount, USDC.decimals) + ' USDC';
const lookup = name => offers.find(offer => offer.agentId === name);
const docs = 'https://web3.binance.com/en/dev-docs/products/agentic-wallet/use-cases/developer-mode';
let page = 'pay';
let selected;
let records = readRecords();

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

const textField = (label, name, placeholder, max, value = '') =>
  '<div><div class="label-row"><label for="' + name + '">' + label + '</label></div>' +
  '<div class="control"><input id="' + name + '" name="' + name + '" maxlength="' + max + '" value="' +
  html(value) + '" placeholder="' + placeholder + '" spellcheck="false" autocapitalize="none" autocomplete="off" required></div></div>';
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
    '<div class="hero-actions"><a class="button primary" href="#pay">' + icon('send') + 'Pay an agent</a>' +
    '<a class="button" href="#receive">' + icon('link') + 'Share a payment link</a></div></section>';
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
  const link = checkoutLink(offer.agentId, location.href).href;
  $('#share-target').dataset.copy = link;
  return '<div class="checkout-grid"><div class="stack">' + panel('Your report link',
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
  const subtitle = { pay: 'Review a report offer from a Binance .ai Agent ID.', receive: 'Share an offer with your buyers.', activity: 'Verify and share BNB Smart Chain receipts.' };
  $('#current-page').textContent = pages[page];
  for (const link of document.querySelectorAll('[data-page]')) {
    if (link.dataset.page === page) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  main.innerHTML = '<header class="heading"><div><h1>' + pages[page] + '</h1><p>' + subtitle[page] +
    '</p></div><span class="mode-tag"><i></i>' + (live ? 'Mainnet pilot' : 'Preview mode') + '</span></header>' +
    ({ pay: renderPay, receive: renderReceive, activity: renderActivity }[page])();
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
  const heading = { reset: 'Reset prior USDC allowance', approve: 'Approve exact USDC amount', pay: 'Confirm report payment' };
  const next = {
    reset: 'After the zero allowance confirms, prepare the checkout again to get the exact approval preview.',
    approve: 'After the approval confirms, prepare the checkout again to get the payment preview.',
    pay: 'After payment confirms, return with the transaction hash to verify the receipt.'
  };
  modal(heading[step], meta([['Buyer', prepared.payer], ['Seller', prepared.payee], ['Report total', amountLabel(prepared)],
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
  const button = form.querySelector('button[type="submit"]');
  const message = form.querySelector('.form-error');
  if (!button || button.disabled) return;
  if (message) message.textContent = '';
  button.disabled = true;
  try {
    if (form.id === 'find') {
      const name = inputAgentName(values.get('query'), location.href);
      if (!lookup(name)) throw new Error('There is no published report for ' + name + '.');
      const next = checkoutLink(name, location.href).hash;
      if (location.hash === next) navigate();
      else location.hash = next;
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
