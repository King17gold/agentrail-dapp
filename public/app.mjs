
import {
  ABI, NETWORKS, address, agentId, allowance, approval, assertChain, formatUnits, gasBalance,
  prepareAgentPayment, quoteSwap, receiptAgentId, receiptConfirmsPayment, resolveAgent,
  simulate, swapTransaction, tokenBalance, tokenMetadata, units
} from './evm.mjs';
import { drawNetwork, paintIcons } from './visuals.mjs';
import { initWebInstall, metaMaskLink, nativePlatform, onAppleMobile, walletBrowserTarget } from './mobile.mjs';
import {
  PAGE, SAMPLE_ACTIVITY, SAMPLE_AGENTS, SAMPLE_TOKENS, activity, agentsPage, assets,
  balanceText, heading, hero, html, icon, payment, settingsPage, shortAddress, swapPage, tokenIcon, txLink
} from './views.mjs';

const $ = selector => document.querySelector(selector);
const main = $('#main');
const dialog = $('#dialog');
const promptInstall = initWebInstall($('[data-action="install"]'));
const storeKey = key => 'agentrail-v1-' + key;
function stored(key, fallback) {
  try { return JSON.parse(localStorage.getItem(storeKey(key))) ?? fallback; }
  catch { return fallback; }
}
function save(key, value) {
  try { localStorage.setItem(storeKey(key), JSON.stringify(value)); }
  catch { /* Keep the session usable if storage is unavailable. */ }
}

const state = {
  page: 'overview', networkId: 97, provider: null, account: null, version: 0, gas: null, balances: {},
  custom: stored('tokens', {}), records: stored('activity', []), writing: false,
  pay: { id: '', token: '', amount: '' }, swap: { from: '', to: '', amount: '', slippage: 50 }
};
const providers = new Map();
let walletEvents;
let confirm;
let receiptsRunning = false;
let choosingWallet = false;
const net = () => NETWORKS[state.networkId];
const req = (provider, method, params = []) => provider.request({ method, params });
const activeRows = () => state.records.filter(row => row.chain === state.networkId && row.account === state.account);
const tokenList = () => state.account ? [...net().tokens, ...(state.custom[state.networkId] ?? [])].map(token => ({
  ...token, key: token.address.toLowerCase(), balance: state.balances[token.address.toLowerCase()]
})) : SAMPLE_TOKENS;

function render() {
  const network = net();
  const preview = !state.account;
  const tokens = tokenList();
  const rows = preview ? SAMPLE_ACTIVITY : activeRows();
  $('#network-name').textContent = network.label;
  $('#side-network').textContent = network.id === 97 ? 'Testnet' : 'Mainnet';
  $('#wallet-label').textContent = preview ? 'Connect wallet' : shortAddress(state.account);
  $('#current-page').textContent = PAGE[state.page][0];
  for (const link of document.querySelectorAll('[data-page]')) {
    if (link.dataset.page === state.page) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  const pages = {
    overview: () => '<div class="dashboard"><div class="stack overview-left">' + hero(state, tokens, network) + assets(tokens, preview) +
      '</div><div class="stack overview-right">' + payment(tokens, state.pay, preview) + activity(rows.slice(0, 3), network, true, preview) + '</div></div>',
    send: () => '<div class="section-grid">' + payment(tokens, state.pay, preview) + assets(tokens, preview, true) + '</div>',
    swap: () => swapPage(tokens, state.swap, preview, network),
    agents: () => agentsPage(state, preview, rows.filter(row => row.kind === 'agents' && row.id)),
    activity: () => activity(rows, network, false, preview),
    settings: () => settingsPage(state, network, tokens)
  };
  main.innerHTML = heading(state.page, preview) + pages[state.page]();
  paintIcons();
  drawNetwork($('.hero-art'));
}

function navigate() {
  const page = location.hash.slice(1);
  state.page = Object.hasOwn(PAGE, page) ? page : 'overview';
  document.body.classList.remove('menu-open');
  $('[data-action="menu"]').setAttribute('aria-expanded', 'false');
  render();
  window.scrollTo(0, 0);
}

function goTo(page) {
  if (location.hash === '#' + page) render();
  else location.hash = page;
}

function toast(message) {
  const node = document.createElement('div');
  node.className = 'toast';
  node.textContent = message;
  $('#notices').append(node);
  window.setTimeout(() => node.remove(), 4600);
}

function errorMessage(error) {
  if (error?.code === 4001 || error?.code === 'ACTION_REJECTED') return 'The wallet request was declined.';
  if (error?.code === -32002) return 'A wallet request is already open. Check your browser wallet.';
  return String(error?.message || error || 'Something went wrong.').slice(0, 300);
}

function modal(title, body, action) {
  confirm = action;
  dialog.innerHTML = '<header class="dialog-head"><h2 id="dialog-title">' + html(title) +
    '</h2><button class="icon-button" type="button" data-action="close" aria-label="Close">' + icon('close') +
    '</button></header><div class="dialog-body">' + body + '<div class="form-error" id="dialog-error" role="alert"></div></div>';
  paintIcons(dialog);
  if (!dialog.open) dialog.showModal();
}

const okay = (label, action = 'confirm', symbol = 'arrow') =>
  '<button class="button primary full" type="button" data-action="' + action + '">' + html(label) + ' ' + icon(symbol) + '</button>';

function closeModal() {
  if (dialog.open) dialog.close();
  confirm = null;
}

function metadata(rows) {
  return '<dl class="metadata">' + rows.map(([label, value]) =>
    '<div><dt>' + html(label) + '</dt><dd>' + value + '</dd></div>').join('') + '</dl>';
}

function selectedContext() {
  if (!state.provider || !state.account) throw new Error('Connect a browser wallet first.');
  return { provider: state.provider, account: state.account, network: net(), version: state.version };
}

async function assertContext(context) {
  const { provider, network, account, version } = context;
  if (version !== state.version || provider !== state.provider || account !== state.account) {
    throw new Error('The wallet or network changed. Review this action again.');
  }
  await assertChain(provider, network);
  const accounts = await req(provider, 'eth_accounts');
  if (!accounts?.some(value => value.toLowerCase() === account) || version !== state.version) {
    throw new Error('The connected account changed. Review this action again.');
  }
}

async function refreshBalances() {
  if (!state.account) return;
  const context = selectedContext();
  try {
    await assertContext(context);
    const values = tokenList();
    const results = await Promise.allSettled([
      gasBalance(context.provider, context.account),
      ...values.map(token => tokenBalance(context.provider, token.address, context.account))
    ]);
    if (context.version !== state.version) return;
    state.gas = results[0].status === 'fulfilled' ? results[0].value : null;
    state.balances = Object.fromEntries(values.map((token, i) => [token.key,
      results[i + 1].status === 'fulfilled' ? results[i + 1].value : undefined]));
    if (state.page !== 'agents' && !$('#main form button[type=submit]:disabled')) render();
  } catch { /* A context change invalidates the in-flight reads. */ }
}

async function checkReceipts() {
  if (!state.account || receiptsRunning) return;
  const context = selectedContext();
  const pending = activeRows().filter(record => record.status === 'Pending');
  if (!pending.length) return;
  receiptsRunning = true;
  let changed = false;
  try {
    await assertContext(context);
    for (const record of pending) {
      if (context.version !== state.version) break;
      const receipt = await req(context.provider, 'eth_getTransactionReceipt', [record.hash]).catch(() => null);
      if (!receipt || context.version !== state.version) continue;
      record.status = Number(receipt.status) === 1 ? 'Confirmed' : 'Failed';
      if (record.kind === 'send' && record.status === 'Confirmed' && !receiptConfirmsPayment(receipt, record)) {
        record.status = 'Unverified';
      }
      if (record.kind === 'agents' && record.status === 'Confirmed') {
        record.id = receiptAgentId(receipt, context.network, context.account);
        record.status = record.id == null ? 'Unverified' : 'Confirmed';
        if (record.id != null) {
          record.title = 'Registered agent #' + record.id;
          toast('Agent #' + record.id + ' registered on ' + context.network.label + '.');
        }
      }
      changed = true;
    }
    if (changed) {
      save('activity', state.records);
      if (state.page === 'agents') render();
      await refreshBalances();
    }
  } catch { /* Keep pending entries available for the next receipt check. */ }
  finally { receiptsRunning = false; }
}

function invalidateContext() {
  state.version++;
  state.gas = null;
  state.balances = {};
  closeModal();
  render();
  void refreshBalances();
  void checkReceipts();
}

async function switchChain(provider, network) {
  if (Number(await req(provider, 'eth_chainId')) === network.id) return;
  try {
    await req(provider, 'wallet_switchEthereumChain', [{ chainId: network.hex }]);
  } catch (error) {
    if (error.code !== 4902 && error.data?.originalError?.code !== 4902) throw error;
    await req(provider, 'wallet_addEthereumChain', [{
      chainId: network.hex, chainName: network.chainName,
      nativeCurrency: { name: network.gasSymbol, symbol: network.gasSymbol, decimals: 18 },
      rpcUrls: [network.rpc], blockExplorerUrls: [network.explorer]
    }]);
    if (Number(await req(provider, 'eth_chainId')) !== network.id) {
      await req(provider, 'wallet_switchEthereumChain', [{ chainId: network.hex }]);
    }
  }
  await assertChain(provider, network);
}

function disconnect() {
  if (walletEvents) {
    const { provider, accounts, chain, closed } = walletEvents;
    provider.removeListener?.('accountsChanged', accounts);
    provider.removeListener?.('chainChanged', chain);
    provider.removeListener?.('disconnect', closed);
    walletEvents = null;
  }
  state.provider = null;
  state.account = null;
  state.pay = { id: '', token: '', amount: '' };
  state.swap = { from: '', to: '', amount: '', slippage: 50 };
  invalidateContext();
}

async function connectWallet(key) {
  if (state.writing) throw new Error('Finish the current wallet request first.');
  const provider = providers.get(key)?.provider;
  if (!provider) throw new Error('No compatible wallet was found.');
  const accounts = await req(provider, 'eth_requestAccounts');
  if (!accounts?.length) throw new Error('Select an account in the wallet.');
  const account = address(accounts[0]);
  await switchChain(provider, net());
  const currentAccounts = await req(provider, 'eth_accounts');
  if (!currentAccounts?.some(value => value.toLowerCase() === account)) throw new Error('The wallet account changed. Connect again.');
  state.provider = provider;
  state.account = account;
  state.pay = { id: '', token: '', amount: '' };
  state.swap = { from: '', to: '', amount: '', slippage: 50 };
  const onAccounts = list => {
    if (state.provider !== provider) return;
    if (!list?.length) return disconnect();
    state.account = address(list[0]);
    state.pay = { id: '', token: '', amount: '' };
    invalidateContext();
  };
  const onChain = value => {
    if (state.provider !== provider) return;
    const chain = Number(value);
    if (NETWORKS[chain]) state.networkId = chain;
    else toast('Switch your wallet to a BNB Smart Chain network.');
    state.pay = { id: '', token: '', amount: '' };
    state.swap = { from: '', to: '', amount: '', slippage: 50 };
    invalidateContext();
  };
  const onDisconnect = () => { if (state.provider === provider) disconnect(); };
  provider.on?.('accountsChanged', onAccounts);
  provider.on?.('chainChanged', onChain);
  provider.on?.('disconnect', onDisconnect);
  walletEvents = { provider, accounts: onAccounts, chain: onChain, closed: onDisconnect };
  invalidateContext();
  toast('Wallet connected to ' + net().label + '.');
}

function connectDialog() {
  if (state.account) {
    modal('Connected wallet', metadata([['Network', net().label], ['Address', '<span class="code">' + html(state.account) + '</span>']]) +
      '<div class="dialog-actions"><button class="button" data-copy="' + state.account + '">' + icon('copy') + 'Copy address</button>' +
      '<button class="button" data-action="disconnect">Disconnect</button></div>');
    return;
  }
  const injected = window.ethereum ?? window.trustwallet?.ethereum;
  if (!providers.size && injected?.request) providers.set('injected', { name: 'Browser wallet', provider: injected });
  if (!providers.size) {
    const site = walletBrowserTarget();
    const onPhone = nativePlatform() || onAppleMobile() || /Android/i.test(navigator.userAgent);
    if (site && onPhone) {
      modal('Connect wallet', '<p class="callout">Open AgentRail in MetaMask’s mobile browser to connect and sign.</p>' +
        '<a class="button primary full" href="' + html(metaMaskLink(site)) + '">' + icon('wallet') + 'Open in MetaMask ' + icon('external') + '</a>' +
        '<p class="wallet-origin">' + html(site.href) + '</p>');
    } else {
      const guidance = onPhone ? 'Open a published HTTPS copy of AgentRail in your mobile wallet’s browser to sign.' :
        'Open AgentRail in a browser with a BNB-compatible wallet extension, such as MetaMask or Rabby.';
      modal('Connect wallet', '<p class="callout">' + guidance + ' You can explore the wallet in preview mode here.</p>');
    }
    return;
  }
  modal('Connect wallet', '<div class="dialog-choices">' + [...providers].map(([key, entry]) =>
    '<button class="choice" type="button" data-wallet="' + html(key) + '"><span class="inline">' + icon('wallet') + html(entry.name) +
    '</span>' + icon('chevron-right') + '</button>').join('') + '</div>');
}

function networkDialog() {
  modal('Choose network', '<div class="dialog-choices">' + [NETWORKS[97], NETWORKS[56]].map(network =>
    '<button class="choice" type="button" data-network="' + network.id + '"><span class="inline"><span class="chain-mark" data-icon="bnb"></span>' +
    '<span><strong>' + network.label + '</strong><br><small>' + (network.id === 97 ? 'Test tokens' : 'Real funds') +
    '</small></span></span>' + icon(network.id === state.networkId ? 'check' : 'chevron-right') + '</button>').join('') + '</div>');
}

async function selectNetwork(id) {
  if (state.writing) throw new Error('Finish the current wallet request first.');
  const network = NETWORKS[id];
  if (!network) return;
  if (state.provider) await switchChain(state.provider, network);
  if (state.networkId === id) { closeModal(); return; }
  state.networkId = id;
  state.pay = { id: '', token: '', amount: '' };
  state.swap = { from: '', to: '', amount: '', slippage: 50 };
  invalidateContext();
}

async function broadcast(context, transaction, data) {
  await assertContext(context);
  const hash = await req(context.provider, 'eth_sendTransaction', [{ ...transaction, chainId: context.network.hex }]);
  if (!/^0x[\da-f]{64}$/i.test(hash)) throw new Error('The wallet returned an invalid transaction hash. Check your wallet before retrying.');
  const record = { ...data, hash, chain: context.network.id, account: context.account, time: Date.now(), status: 'Pending' };
  state.records.unshift(record);
  save('activity', state.records);
  return record;
}

function submitted(record, network) {
  modal('Transaction submitted', metadata([['Network', network.label], ['Transaction', txLink(network, record.hash)]]) +
    '<p class="callout">The transaction is pending. Track its confirmation in Activity.</p>' + okay('View activity', 'view-activity'));
  if (state.page === 'overview' || state.page === 'activity') render();
  void checkReceipts();
}

function previewAgent(id) {
  const found = SAMPLE_AGENTS.find(agent => agent.id === id);
  if (!found) throw new Error('Try sample ID 1042, 2187 or 3410, or connect to look up a live agent.');
  return found;
}

async function reviewPayment() {
  const id = agentId(state.pay.id);
  const token = tokenList().find(entry => entry.key === state.pay.token) || tokenList()[0];
  if (!token) throw new Error('Add the BEP-20 token you want to send.');
  const amount = state.pay.amount;
  const value = units(amount, token.decimals);
  if (!state.account) {
    const sample = previewAgent(id);
    if (value > units(token.amount, token.decimals)) throw new Error('This exceeds the sample balance.');
    modal('Review payment', metadata([
      ['Agent', html(sample.name + ' · #' + id)], ['Amount', html(formatUnits(value, token.decimals) + ' ' + token.symbol)],
      ['Sample address', '<span class="code">' + sample.recipient + '</span>']
    ]) + '<p class="callout">This is a sample payment. Connect your wallet to resolve a live agent and sign.</p>' + okay('Connect wallet', 'connect', 'wallet'));
    return;
  }
  const context = selectedContext();
  const network = context.network;
  const details = { id, token: token.address, amount, from: context.account };
  const draft = await prepareAgentPayment(context.provider, network, details);
  await assertContext(context);
  const display = formatUnits(draft.value, draft.details.decimals) + ' ' + draft.details.symbol;
  modal('Review payment', metadata([
    ['Agent ID', '#' + id], ['Network', network.label],
    ['Recipient', '<span class="code">' + html(draft.recipient) + '</span>'],
    ['Amount', html(display)], ['Token contract', txLink(network, draft.details.address, 'address')],
    ['Estimated gas', html(formatUnits(draft.estimatedFee, 18, 10) + ' ' + network.gasSymbol)]
  ]) + okay('Sign payment', 'confirm', 'wallet'), async () => {
    await assertContext(context);
    const fresh = await prepareAgentPayment(context.provider, network, { ...details, expectedRecipient: draft.recipient });
    if (fresh.value !== draft.value || fresh.details.decimals !== draft.details.decimals) throw new Error('Token precision changed. Review the payment again.');
    const record = await broadcast(context, fresh.transaction, {
      kind: 'send', title: 'Paid agent #' + id, subtitle: shortAddress(fresh.recipient),
      amount: '−' + display, recipient: fresh.recipient, token: fresh.details.address, value: fresh.value.toString()
    });
    state.pay.amount = '';
    submitted(record, network);
  });
}

async function reviewSwap() {
  const tokens = tokenList();
  const source = tokens.find(token => token.key === state.swap.from);
  const target = tokens.find(token => token.key === state.swap.to);
  if (!source || !target || source.key === target.key) throw new Error('Choose two different BEP-20 tokens.');
  const value = units(state.swap.amount, source.decimals);
  const slippage = state.swap.slippage;
  if (!state.account) {
    if (value > units(source.amount, source.decimals)) throw new Error('This exceeds the sample balance.');
    const rates = { USDT: 100n, USDC: 100n, CAKE: 250n };
    const output = value * rates[source.key] / rates[target.key];
    modal('Review swap', metadata([
      ['You pay', html(formatUnits(value, source.decimals) + ' ' + source.symbol)],
      ['Sample output', html(formatUnits(output, target.decimals, 6) + ' ' + target.symbol)],
      ['Slippage', slippage / 100 + '%']
    ]) + '<p class="callout">Connect your wallet for an on-chain quote.</p>' + okay('Connect wallet', 'connect', 'wallet'));
    return;
  }
  const context = selectedContext();
  const { provider, network, account } = context;
  await assertContext(context);
  const [currentFunds, quote, approved] = await Promise.all([
    tokenBalance(provider, source.address, account),
    quoteSwap(provider, network, value, source.address, target.address, slippage),
    allowance(provider, source.address, account, network.router)
  ]);
  if (value > currentFunds) throw new Error('This wallet has insufficient ' + source.symbol + '.');
  await assertContext(context);
  const action = approved >= value ? 'swap' : approved === 0n ? 'approve' : 'reset';
  const labels = { swap: 'Sign swap', approve: 'Approve exact amount', reset: 'Reset allowance' };
  const notes = {
    swap: 'The swap uses the minimum amount shown above and expires 5 minutes after the quote.',
    approve: 'Approve this amount for PancakeSwap V2, then review the swap again after confirmation.',
    reset: 'The router already has a lower allowance. Reset it to zero, then review the swap again.'
  };
  const spent = formatUnits(value, source.decimals) + ' ' + source.symbol;
  modal('Review swap', metadata([
    ['Network', network.label], ['You pay', html(spent)],
    ['Source token', txLink(network, source.address, 'address')],
    ['Output token', txLink(network, target.address, 'address')],
    ['Estimated output', html(formatUnits(quote.output, target.decimals) + ' ' + target.symbol)],
    ['Minimum output', html(formatUnits(quote.minimum, target.decimals) + ' ' + target.symbol)],
    ['Route', html(quote.path.length === 3 ? source.symbol + ' → WBNB → ' + target.symbol : source.symbol + ' → ' + target.symbol)],
    ['Router', txLink(network, network.router, 'address')]
  ]) + '<p class="callout">' + notes[action] + '</p>' + okay(labels[action], 'confirm', 'wallet'), async () => {
    await assertContext(context);
    const currentAllowance = await allowance(provider, source.address, account, network.router);
    if (currentAllowance !== approved) throw new Error('The allowance changed. Review a new quote.');
    if (action === 'swap' && Date.now() / 1000 > quote.deadline) throw new Error('This quote expired. Review a new quote.');
    const transaction = action === 'swap' ? swapTransaction(network, quote, account) :
      approval(source.address, account, network.router, action === 'reset' ? 0n : quote.value);
    await simulate(provider, transaction, action !== 'swap');
    const record = await broadcast(context, transaction, {
      kind: 'swap', title: action === 'swap' ? 'Swapped ' + source.symbol + ' for ' + target.symbol :
        action === 'reset' ? 'Reset ' + source.symbol + ' allowance' : 'Approved ' + source.symbol,
      subtitle: 'PancakeSwap V2', amount: action === 'swap' ? '−' + spent : ''
    });
    if (action === 'swap') state.swap.amount = '';
    submitted(record, network);
  });
}

function registerDialog() {
  if (!state.account) return connectDialog();
  const context = selectedContext();
  modal('Register agent ID', metadata([['Network', context.network.label], ['Initial payment address', '<span class="code">' + state.account + '</span>']]) +
    '<p class="callout">The registry assigns a numeric ID when the transaction confirms. Find it under Agent directory or Activity.</p>' +
    okay('Sign registration', 'confirm', 'wallet'), async () => {
    await assertContext(context);
    const transaction = { from: context.account, to: context.network.registry, data: ABI.register, value: '0x0' };
    await simulate(context.provider, transaction);
    const record = await broadcast(context, transaction, { kind: 'agents', title: 'Registered an agent', subtitle: 'ERC-8004', amount: '' });
    submitted(record, context.network);
  });
}

async function lookup(form) {
  const id = agentId(new FormData(form).get('id'));
  const context = state.account ? selectedContext() : null;
  const entry = context ? await resolveLive(context, id) : previewAgent(id);
  const node = $('#lookup-result');
  if (!node || !form.isConnected) return;
  node.innerHTML = metadata([
    ['Agent', html((entry.name ? entry.name + ' · ' : '') + '#' + id)],
    [context ? 'Payment wallet' : 'Sample wallet', '<span class="code">' + html(entry.recipient) + '</span>']
  ]) + '<div class="inline result"><button class="button small primary" data-use-id="' + html(id) + '">Use agent ID ' + icon('arrow') +
    '</button>' + (context ? '<button class="button small" data-copy="' + html(entry.recipient) + '">' + icon('copy') + 'Copy address</button>' : '') + '</div>';
  paintIcons(node);
}

async function resolveLive(context, id) {
  await assertContext(context);
  const result = await resolveAgent(context.provider, context.network, id);
  await assertContext(context);
  return result;
}

function addTokenDialog() {
  if (!state.account) {
    modal('Add a BEP-20 token', '<p class="callout">Connect a wallet to import tokens on ' + net().label + '.</p>' + okay('Connect wallet', 'connect', 'wallet'));
    return;
  }
  modal('Add a BEP-20 token', '<form class="form" id="add-token-form" novalidate><div><div class="label-row"><label for="contract">Contract address</label></div>' +
    '<div class="control">' + icon('link') + '<input id="contract" name="contract" maxlength="42" placeholder="0x…" autocomplete="off"></div></div>' +
    '<div class="form-error" role="alert"></div><button class="button primary full" type="submit">Check token ' + icon('search') + '</button></form>');
}

async function checkToken(form) {
  const context = selectedContext();
  await assertContext(context);
  const contract = address(String(new FormData(form).get('contract')).trim());
  if (tokenList().some(token => token.key === contract)) throw new Error('This token is already tracked.');
  const token = await tokenMetadata(context.provider, contract);
  await assertContext(context);
  modal('Track token', metadata([
    ['Token', html(token.name + ' (' + token.symbol + ')')], ['Network', context.network.label],
    ['Contract', '<span class="code">' + token.address + '</span>']
  ]) + okay('Add token', 'confirm', 'plus'), async () => {
    await assertContext(context);
    if (tokenList().some(entry => entry.key === contract)) throw new Error('This token is already tracked.');
    state.custom[context.network.id] = [...(state.custom[context.network.id] ?? []), token];
    save('tokens', state.custom);
    closeModal();
    render();
    void refreshBalances();
    toast(token.symbol + ' added.');
  });
}

function receiveDialog() {
  if (!state.account) return connectDialog();
  const ids = activeRows().filter(row => row.kind === 'agents' && row.id).map(row => '#' + row.id);
  modal('Receive tokens', metadata([
    ['Network', net().label], ['Wallet address', '<span class="code">' + state.account + '</span>'],
    ['Registered IDs', ids.length ? html(ids.join(', ')) : 'See Agent directory']
  ]) + '<button class="button primary full" data-copy="' + state.account + '">' + icon('copy') + 'Copy address</button>');
}

function syncForm(form) {
  const values = Object.fromEntries(new FormData(form));
  if (form.id === 'payment-form') state.pay = values;
  if (form.id === 'swap-form') state.swap = { ...values, slippage: Number(values.slippage) };
}

function updatePaymentToken(form) {
  const token = tokenList().find(entry => entry.key === form.elements.token.value);
  $('#pay-token-icon').innerHTML = token ? tokenIcon(token.symbol, true) : '';
  $('#pay-balance').textContent = token && (!state.account || token.balance != null) ?
    'Available ' + balanceText(token) + ' ' + token.symbol : '';
  paintIcons(form);
}

const formActions = { 'payment-form': reviewPayment, 'swap-form': reviewSwap, 'lookup-form': lookup, 'add-token-form': checkToken };
document.addEventListener('input', event => {
  const form = event.target.form;
  if (!form) return;
  syncForm(form);
  form.querySelector('.form-error').textContent = '';
  if (form.id === 'lookup-form') $('#lookup-result').innerHTML = '';
  if (form.id === 'payment-form' && event.target.name === 'token') updatePaymentToken(form);
});
document.addEventListener('submit', async event => {
  const form = event.target;
  const run = formActions[form.id];
  if (!run) return;
  event.preventDefault();
  if (form.dataset.pending) return;
  const submit = event.submitter || form.querySelector('button:not([type=button])');
  const error = form.querySelector('.form-error');
  form.dataset.pending = 'true';
  if (submit) submit.disabled = true;
  error.textContent = '';
  syncForm(form);
  try { await run(form); }
  catch (failure) { error.textContent = errorMessage(failure); }
  finally {
    delete form.dataset.pending;
    if (submit) submit.disabled = false;
  }
});

const actions = {
  menu: button => {
    document.body.classList.toggle('menu-open');
    button.setAttribute('aria-expanded', String(document.body.classList.contains('menu-open')));
  },
  close: closeModal, connect: connectDialog, disconnect, network: networkDialog,
  install: async () => {
    if (await promptInstall()) return;
    if (onAppleMobile()) modal('Install AgentRail', '<p class="callout">Open this page in Safari. Tap Share, choose Add to Home Screen, then tap Add.</p>');
  },
  receive: receiveDialog, register: registerDialog, 'add-token': addTokenDialog,
  'view-activity': () => { closeModal(); goTo('activity'); },
  'max-payment': () => {
    const form = $('#payment-form');
    const token = tokenList().find(entry => entry.key === form.elements.token.value);
    if (!token || (token.balance == null && !token.amount)) return;
    form.elements.amount.value = token.amount || formatUnits(token.balance, token.decimals);
    syncForm(form);
    form.querySelector('.form-error').textContent = '';
    form.elements.amount.focus();
  },
  reverse: () => {
    syncForm($('#swap-form'));
    [state.swap.from, state.swap.to] = [state.swap.to, state.swap.from];
    render();
  },
  confirm: async () => {
    if (!confirm || state.writing) return;
    const run = confirm;
    state.writing = true;
    try { await run(); }
    finally { state.writing = false; }
  }
};

document.addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button || button.disabled) return;
  const { action, useId, network, wallet, tokenSend, copy } = button.dataset;
  const changesWallet = network != null || wallet != null;
  if (changesWallet && choosingWallet) return;
  if (changesWallet) choosingWallet = true;
  try {
    if (action === 'confirm' || network != null || wallet != null) button.disabled = true;
    if (network != null) await selectNetwork(Number(network));
    else if (wallet != null) await connectWallet(wallet);
    else if (useId != null) { state.pay.id = useId; goTo('send'); }
    else if (tokenSend != null) { state.pay.token = tokenSend; goTo('send'); }
    else if (copy != null) { await navigator.clipboard.writeText(copy); toast('Address copied.'); }
    else if (Object.hasOwn(actions, action)) await actions[action](button);
  } catch (error) {
    if (dialog.open) $('#dialog-error').textContent = errorMessage(error);
    else toast(errorMessage(error));
  } finally {
    if (changesWallet) choosingWallet = false;
    if (action === 'confirm' || network != null || wallet != null) button.disabled = false;
  }
});

window.addEventListener('eip6963:announceProvider', event => {
  const { info, provider } = event.detail ?? {};
  if (typeof provider?.request === 'function' && typeof info?.uuid === 'string') {
    providers.set(info.uuid, { name: typeof info.name === 'string' ? info.name.slice(0, 60) : 'Browser wallet', provider });
  }
});
window.dispatchEvent(new Event('eip6963:requestProvider'));
dialog.addEventListener('cancel', event => {
  if (state.writing) event.preventDefault();
  else confirm = null;
});
window.addEventListener('hashchange', navigate);
window.addEventListener('resize', () => drawNetwork($('.hero-art')));
window.setInterval(checkReceipts, 4_000);
navigate();
