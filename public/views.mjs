
import { formatUnits } from './evm.mjs';

export const PAGE = {
  overview: ['Overview', 'Agent wallet', 'Send BEP-20 tokens by agent ID and swap on BNB Smart Chain.'],
  send: ['Send payment', 'Send payment', 'Pay an agent using their ERC-8004 ID.'],
  swap: ['Swap', 'Swap tokens', 'Exchange BEP-20 tokens on PancakeSwap V2.'],
  agents: ['Agent directory', 'Agent directory', 'Find an agent’s payment wallet or register an ID of your own.'],
  activity: ['Activity', 'Activity', 'Track payments, swaps and registrations submitted through this browser.'],
  settings: ['Settings', 'Settings', 'Manage your network, wallet connection and tracked tokens.']
};

export const SAMPLE_TOKENS = [
  { name: 'Tether USD', symbol: 'USDT', key: 'USDT', decimals: 18, amount: '8250.00', usd: '8,250.00' },
  { name: 'USD Coin', symbol: 'USDC', key: 'USDC', decimals: 18, amount: '3700.00', usd: '3,700.00' },
  { name: 'PancakeSwap', symbol: 'CAKE', key: 'CAKE', decimals: 18, amount: '212.20', usd: '530.50' }
];
export const SAMPLE_AGENTS = [
  { id: '1042', name: 'Atlas Research', recipient: '0x0000000000000000000000000000000000001042' },
  { id: '2187', name: 'Vector Studio', recipient: '0x0000000000000000000000000000000000002187' },
  { id: '3410', name: 'Echo Data', recipient: '0x0000000000000000000000000000000000003410' }
];
export const SAMPLE_ACTIVITY = [
  { kind: 'send', title: 'Paid Atlas Research', subtitle: 'Agent #1042 · Today, 10:42', amount: '−125.00 USDT', status: 'Confirmed' },
  { kind: 'swap', title: 'Swapped USDC for CAKE', subtitle: 'PancakeSwap V2 · Today, 09:16', amount: '−250.00 USDC', status: 'Confirmed' },
  { kind: 'send', title: 'Paid Vector Studio', subtitle: 'Agent #2187 · Yesterday', amount: '−80.00 USDT', status: 'Confirmed' }
];

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const html = value => String(value ?? '').replace(/[&<>"']/g, char => ENTITIES[char]);
export const icon = key => '<span data-icon="' + key + '"></span>';
export const shortAddress = value => value.slice(0, 6) + '…' + value.slice(-4);
export const statusClass = status => ({ Pending: 'pending', Failed: 'failed', Unverified: 'failed' })[status] || '';

export const txLink = (network, value, kind = 'tx') =>
  '<a class="link-button code" href="' + network.explorer + '/' + kind + '/' + html(value) + '" target="_blank" rel="noopener noreferrer">' +
  html(shortAddress(value)) + icon('external') + '</a>';

const comma = number => number.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const displayAmount = amount => {
  const [whole, fraction] = amount.split('.');
  return comma(whole) + (fraction ? '.' + fraction : '');
};
export const balanceText = token => {
  if (token.amount) return displayAmount(token.amount);
  if (token.balance == null) return '—';
  const text = formatUnits(token.balance, token.decimals, 6);
  return text === '0' && token.balance > 0n ? '<0.000001' : displayAmount(text);
};

export function tokenIcon(symbol, mini = false) {
  const type = symbol.toLowerCase();
  const branded = ['usdt', 'usdc', 'cake', 'bnb'].includes(type);
  return '<span class="token ' + (branded ? 'token-' + type : '') + (mini ? ' token-mini' : '') + '">' +
    (branded ? icon(type) : html(symbol.slice(0, 1))) + '</span>';
}

export function heading(page, preview) {
  const [, title, description] = PAGE[page];
  return '<header class="heading"><div><h1>' + title + '</h1><p>' + description + '</p></div>' +
    (preview ? '<span class="mode-tag"><i></i>Preview mode</span>' : '') + '</header>';
}

export function hero(state, tokens, network) {
  const preview = !state.account;
  const count = tokens.filter(token => token.balance > 0n).length;
  return '<section class="panel hero" aria-label="Portfolio balance"><canvas class="hero-art" aria-hidden="true"></canvas>' +
    '<div class="hero-label">' + icon('wallet') + (preview ? 'Portfolio balance' : 'Gas balance') + '</div>' +
    (preview ? '<span class="pill hero-preview">Sample balance</span>' : '') +
    '<div class="hero-value' + (preview ? '' : ' connected') + '">' +
    (preview ? '$12,480.50' : state.gas == null ? '—' : html(formatUnits(state.gas, 18, 8)) + ' ' + network.gasSymbol) + '</div>' +
    '<p class="hero-detail">' + (preview ? 'Across 3 BEP-20 assets' : count + ' funded BEP-20 ' + (count === 1 ? 'asset' : 'assets')) + '</p>' +
    '<div class="hero-actions"><a class="button primary" href="#send">' + icon('send') + 'Send payment</a>' +
    '<button class="button" data-action="receive">' + icon('copy') + 'Receive</button>' +
    '<a class="button" href="#swap">' + icon('swap') + 'Swap</a></div></section>';
}

export function assets(tokens, preview, compact = false) {
  const rows = tokens.map(token => '<tr><td><div class="asset-identity">' + tokenIcon(token.symbol) +
    '<div><strong>' + html(token.name) + '</strong><small>' + html(token.symbol) + '</small></div></div></td>' +
    '<td class="number">' + html(balanceText(token)) + '</td>' +
    '<td class="number">' + (preview ? '$' + token.usd : '<button class="link-button" type="button" data-token-send="' + html(token.key) + '">Send ' + icon('arrow') + '</button>') +
    '</td></tr>').join('');
  return '<section class="panel assets"><header class="panel-head"><div><h2>' +
    (compact ? 'Available assets' : 'Assets') + '</h2></div>' +
    '<button class="button small" data-action="add-token">' + icon('plus') + 'Add token</button></header>' +
    (!rows ? '<p class="empty">Add a BEP-20 contract address to track its balance.</p>' :
      '<table class="asset-table"><thead><tr><th scope="col">Token</th><th scope="col">Balance</th><th scope="col">' + (preview ? 'Value' : 'Action') +
      '</th></tr></thead><tbody>' + rows + '</tbody></table>') + '</section>';
}

export function tokenOptions(tokens, selected, label) {
  return (tokens.length ? '' : '<option value="">Add token</option>') + tokens.map(token => '<option value="' + html(token.key) + '" ' +
    (token.key === selected ? 'selected' : '') + ' aria-label="' + html(token.symbol + ' ' + label) + '">' + html(token.symbol) + '</option>').join('');
}

export function payment(tokens, draft, preview) {
  const token = tokens.find(entry => entry.key === draft.token) || tokens[0];
  return '<section class="panel pay"><header class="pay-title"><div><h2>Send payment</h2><p>Pay an agent with BEP-20 tokens.</p></div><span class="feature-icon" data-icon="send"></span></header>' +
    '<form class="form" id="payment-form" novalidate><div><div class="label-row"><label for="pay-id">Agent ID</label><a class="link-button" href="#agents">Find agent ' + icon('chevron-right') + '</a></div>' +
    '<div class="control">' + icon('hash') + '<input id="pay-id" name="id" autocomplete="off" inputmode="numeric" maxlength="79" placeholder="e.g. 1042" value="' + html(draft.id) + '"></div></div>' +
    '<div><div class="label-row"><label for="pay-amount">Amount</label></div><div class="control amount-control"><input id="pay-amount" name="amount" inputmode="decimal" maxlength="116" placeholder="0.00" value="' +
    html(draft.amount) + '"><div class="amount-select"><span id="pay-token-icon">' + (token ? tokenIcon(token.symbol, true) : '') + '</span><select aria-label="Payment token" name="token">' +
    tokenOptions(tokens, token?.key, 'payment token') + '</select></div></div><div class="form-meta"><span id="pay-balance">' +
    (token && (preview || token.balance != null) ? 'Available ' + html(balanceText(token) + ' ' + token.symbol) : ' ') +
    '</span><button class="link-button" type="button" data-action="max-payment">Max</button></div></div>' +
    '<div class="form-error" role="alert"></div><button class="button primary full" type="submit">Review payment ' + icon('arrow') + '</button>' +
    '<p class="form-note">' + icon('shield') + 'Agent wallet resolved on-chain</p></form></section>';
}

export function activity(rows, network, compact = true, preview = true) {
  return '<section class="panel activity"><header class="panel-head"><h2>' + (compact ? 'Recent activity' : 'Transaction history') + '</h2>' +
    (compact ? '<a class="link-button" href="#activity">View all ' + icon('arrow') + '</a>' : '') + '</header>' +
    (rows.length ? '<div class="activity-list">' + rows.map(row => {
      const detail = preview ? html(row.subtitle) : html(row.subtitle) + ' · ' + html(new Date(row.time).toLocaleString());
      const visual = row.kind === 'send' ? 'send' : row.kind === 'agents' ? 'agents' : 'swap';
      return '<div class="activity-row"><span class="activity-mark ' + visual + '" data-icon="' + visual + '"></span>' +
        '<div class="activity-label"><strong>' + html(row.title) + '</strong><small>' + detail + '</small></div>' +
        '<div class="activity-value">' + html(row.amount) + '<small class="' + statusClass(row.status) + '">' + html(row.status) + '</small></div>' +
        (row.hash ? '<a class="icon-button" aria-label="View transaction on BscScan" href="' + network.explorer + '/tx/' + html(row.hash) + '" target="_blank" rel="noopener noreferrer">' + icon('external') + '</a>' : '') + '</div>';
    }).join('') + '</div>' : '<p class="empty">Transactions from this wallet will appear here.</p>') + '</section>';
}

export function swapPage(tokens, draft, preview, network) {
  const source = tokens.find(entry => entry.key === draft.from) || tokens[0];
  const target = tokens.find(entry => entry.key === draft.to) || tokens.find(entry => entry.key !== source?.key);
  return '<div class="section-grid"><section class="panel section-panel"><h2>PancakeSwap V2</h2><p>Trade between two BEP-20 tokens.</p>' +
    '<form class="form" id="swap-form" novalidate><div><div class="label-row"><label for="swap-amount">You pay</label></div>' +
    '<div class="control"><input id="swap-amount" name="amount" inputmode="decimal" maxlength="116" placeholder="0.00" value="' + html(draft.amount) + '">' +
    '<div class="amount-select"><select name="from" aria-label="Token to sell">' + tokenOptions(tokens, source?.key, 'sell') + '</select></div></div></div>' +
    '<div><div class="label-row"><label for="swap-to">You receive</label><button class="link-button" type="button" data-action="reverse">' + icon('swap') + 'Reverse</button></div>' +
    '<div class="control"><select id="swap-to" name="to">' + tokenOptions(tokens, target?.key, 'receive') + '</select></div></div>' +
    '<div><div class="label-row"><label for="slippage">Slippage tolerance</label></div><div class="control"><select id="slippage" name="slippage">' +
    [10, 50, 100, 200].map(bps => '<option value="' + bps + '" ' + (bps === draft.slippage ? 'selected' : '') + '>' + bps / 100 + '%</option>').join('') +
    '</select></div></div><div class="form-error" role="alert"></div><button class="button primary full" type="submit">Review swap ' + icon('arrow') + '</button></form></section>' +
    '<section class="panel section-panel"><h2>Swap settings</h2><p>Quotes compare a direct pool with a route through wrapped BNB.</p>' +
    '<dl class="metadata"><div><dt>Network</dt><dd>' + network.label + '</dd></div><div><dt>Router</dt><dd>' + txLink(network, network.router, 'address') +
    '</dd></div><div><dt>Quote window</dt><dd>5 minutes</dd></div></dl>' + (preview ? '<p class="callout result">Preview quotes use sample rates.</p>' : '') + '</section></div>';
}

export function agentsPage(state, preview, records) {
  const items = preview ? SAMPLE_AGENTS : records;
  return '<div class="section-grid"><div class="stack"><section class="panel section-panel"><h2>Find an agent</h2><p>Look up the payment address for a numeric ERC-8004 ID.</p>' +
    '<form class="form" id="lookup-form" novalidate><div><div class="label-row"><label for="lookup-id">Agent ID</label></div>' +
    '<div class="control">' + icon('hash') + '<input id="lookup-id" name="id" inputmode="numeric" maxlength="79" placeholder="e.g. 1042"></div></div>' +
    '<div class="form-error" role="alert"></div><button class="button primary full">Resolve agent ' + icon('search') + '</button></form><div class="result" id="lookup-result"></div></section>' +
    '<section class="panel section-panel"><h2>Register an agent</h2><p>Mint an ERC-8004 identity with your connected wallet as its initial payment address.</p>' +
    '<button class="button" data-action="register">' + icon('plus') + 'Register agent ID</button></section></div>' +
    '<section class="panel section-panel"><h2>' + (preview ? 'Sample agents' : 'Your registered IDs') + '</h2><p>' +
    (preview ? 'Try one of these IDs in a preview payment.' : 'Registrations submitted through this browser for this wallet.') + '</p>' +
    (items.length ? '<ul class="data-list">' + items.map(entry => '<li><div class="asset-identity"><span class="activity-mark agents" data-icon="agents"></span><div><strong>' +
      html(entry.name || ('Agent #' + entry.id)) + '</strong><small>' + (preview ? '#' + entry.id : html(shortAddress(state.account))) + '</small></div></div>' +
      '<button class="link-button" type="button" data-use-id="' + html(entry.id) + '">Use ID ' + icon('arrow') + '</button></li>').join('') + '</ul>' : '') + '</section></div>';
}

export function settingsPage(state, network, tokens) {
  return '<div class="section-grid"><section class="panel section-panel"><h2>Wallet &amp; network</h2><p>Choose a BNB Smart Chain network and connect your signer.</p>' +
    '<dl class="metadata"><div><dt>Wallet</dt><dd class="code">' + (state.account ? html(state.account) : 'Disconnected') +
    '</dd></div><div><dt>Network</dt><dd>' + network.label + '</dd></div><div><dt>Chain ID</dt><dd>' + network.id +
    '</dd></div><div><dt>Identity registry</dt><dd>' + txLink(network, network.registry, 'address') +
    '</dd></div></dl><div class="inline result"><button class="button small" data-action="network">Change network</button>' +
    '<button class="button small" data-action="connect">' + (state.account ? 'Manage wallet' : 'Connect wallet') + '</button></div></section>' +
    assets(tokens, !state.account) + '</div>';
}
