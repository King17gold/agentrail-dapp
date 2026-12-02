
export const NETWORKS = {
  97: {
    id: 97, hex: '0x61', label: 'BSC Testnet', chainName: 'BNB Smart Chain Testnet',
    gasSymbol: 'tBNB', rpc: 'https://bsc-testnet-dataseed.bnbchain.org',
    explorer: 'https://testnet.bscscan.com',
    registry: '0x8004A818BFB912233c491871b3d84c89A494BD9e',
    router: '0x9Ac64Cc6e4415144C455BD8E4837Fea55603e5c3',
    wrapped: '0xae13d989dac2f0debff460ac112a837c89baa7cd',
    tokens: []
  },
  56: {
    id: 56, hex: '0x38', label: 'BSC Mainnet', chainName: 'BNB Smart Chain',
    gasSymbol: 'BNB', rpc: 'https://bsc-dataseed.bnbchain.org', explorer: 'https://bscscan.com',
    registry: '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432',
    router: '0x10ED43C718714eb63d5aA57B78B54704E256024E',
    wrapped: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
    tokens: [
      { symbol: 'USDT', name: 'Tether USD', address: '0x55d398326f99059fF775485246999027B3197955', decimals: 18 },
      { symbol: 'USDC', name: 'USD Coin', address: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', decimals: 18 },
      { symbol: 'CAKE', name: 'PancakeSwap', address: '0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82', decimals: 18 }
    ]
  }
};

export const ZERO = '0x0000000000000000000000000000000000000000';
const UINT_MAX = (1n << 256n) - 1n;
const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
export const ABI = {
  agentWallet: '0x00339509', register: '0x1aa3a008', decimals: '0x313ce567', name: '0x06fdde03',
  symbol: '0x95d89b41', balance: '0x70a08231', transfer: '0xa9059cbb',
  allowance: '0xdd62ed3e', approve: '0x095ea7b3', amountsOut: '0xd06ca61f', swap: '0x5c11d795'
};

export function address(value) {
  if (typeof value !== 'string' || !/^0x[\da-f]{40}$/i.test(value) || value.toLowerCase() === ZERO) {
    throw new Error('Enter a valid, nonzero wallet or contract address.');
  }
  return value.toLowerCase();
}

function word(value) {
  const number = BigInt(value);
  if (number < 0n || number > UINT_MAX) throw new Error('The value is outside the supported range.');
  return number.toString(16).padStart(64, '0');
}

export function agentId(value) {
  const input = String(value ?? '').trim().replace(/^#/, '');
  if (!/^\d{1,78}$/.test(input) || BigInt(input) > UINT_MAX) throw new Error('Enter a numeric ERC-8004 agent ID.');
  return BigInt(input).toString();
}

export function units(value, decimals) {
  const input = String(value).trim();
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) throw new Error('Unsupported token precision.');
  if (!/^\d{0,78}(\.\d{1,36})?$/.test(input) || !input) throw new Error('Enter a positive token amount.');
  const [whole = '', fraction = ''] = input.split('.');
  if (fraction.length > decimals) throw new Error('This amount has more decimal places than the token supports.');
  const result = BigInt((whole || '0') + fraction.padEnd(decimals, '0'));
  if (result <= 0n || result > UINT_MAX) throw new Error('Enter a positive amount within the token range.');
  return result;
}

export function formatUnits(value, decimals, limit = decimals) {
  const digits = BigInt(value).toString().padStart(decimals + 1, '0');
  if (!decimals) return digits;
  const fraction = digits.slice(-decimals).slice(0, limit).replace(/0+$/, '');
  return digits.slice(0, -decimals) + (fraction ? '.' + fraction : '');
}

function readWord(data, index = 0) {
  const start = 2 + index * 64;
  const slice = typeof data === 'string' ? data.slice(start, start + 64) : '';
  if (!/^0x/i.test(data) || !/^[\da-f]{64}$/i.test(slice)) throw new Error('The contract returned an invalid response.');
  return BigInt('0x' + slice);
}

function readText(data) {
  const offset = data.length === 66 ? 0 : Number(readWord(data));
  const length = offset === 0 ? 32 : Number(readWord(data, offset / 32));
  if (!Number.isSafeInteger(length) || length > 512 || !Number.isSafeInteger(offset) || offset > data.length / 2) throw new Error('Invalid token metadata.');
  const start = offset === 0 ? 2 : 2 + (offset + 32) * 2;
  const encoded = data.slice(start, start + length * 2);
  if (!/^(?:[a-f\d]{2})*$/i.test(encoded) || encoded.length !== length * 2) throw new Error('Invalid token metadata.');
  const bytes = new Uint8Array(encoded.match(/.{2}/g)?.map(hex => Number.parseInt(hex, 16)) ?? []);
  return new TextDecoder().decode(bytes).replace(/\p{C}/gu, '').trim();
}

export function rpcProvider(url) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' && (parsed.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname))) {
    throw new Error('Use HTTPS for the RPC endpoint, or HTTP on localhost.');
  }
  let counter = 0;
  return {
    async request({ method, params = [] }) {
      const id = ++counter;
      const response = await fetch(parsed, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
        signal: AbortSignal.timeout(15_000)
      });
      if (!response.ok) throw new Error('RPC request failed with HTTP ' + response.status + '.');
      const message = await response.json();
      if (message.error) throw Object.assign(new Error(message.error.message), { code: message.error.code, data: message.error.data });
      if (message.id !== id || !Object.hasOwn(message, 'result')) throw new Error('The RPC returned an invalid response.');
      return message.result;
    }
  };
}

const request = (provider, method, ...params) => provider.request({ method, params });
const call = (provider, to, data) => request(provider, 'eth_call', { to, data }, 'latest');

export async function assertChain(provider, network) {
  if (Number(await request(provider, 'eth_chainId')) !== network.id) {
    throw new Error('Switch your wallet to ' + network.label + ' and try again.');
  }
}

export async function resolveAgent(provider, network, input) {
  const id = agentId(input);
  let data;
  try {
    data = await call(provider, network.registry, ABI.agentWallet + word(id));
  } catch (error) {
    if (error.code === 3 || String(error.message).toLowerCase().includes('revert')) {
      throw new Error('Agent #' + id + ' could not be found in the ' + network.label + ' registry.');
    }
    throw error;
  }
  const resolved = readWord(data);
  if (resolved === 0n) throw new Error('Agent #' + id + ' has no payment wallet set on ' + network.label + '.');
  if (resolved >= 1n << 160n) throw new Error('The registry returned an invalid address.');
  return { id, recipient: '0x' + resolved.toString(16).padStart(40, '0') };
}

export async function tokenMetadata(provider, contract) {
  const to = address(contract);
  const decimals = Number(readWord(await call(provider, to, ABI.decimals)));
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) throw new Error('Unsupported token precision.');
  const [symbolData, nameData] = await Promise.allSettled([
    call(provider, to, ABI.symbol), call(provider, to, ABI.name)
  ]);
  const symbol = symbolData.status === 'fulfilled' ? readText(symbolData.value).slice(0, 12) : '';
  const name = nameData.status === 'fulfilled' ? readText(nameData.value).slice(0, 42) : '';
  return { address: to, symbol: symbol || 'TOKEN', name: name || to.slice(0, 10), decimals };
}

export async function tokenBalance(provider, token, holder) {
  return readWord(await call(provider, address(token), ABI.balance + word(address(holder))));
}

export async function gasBalance(provider, holder) {
  return BigInt(await request(provider, 'eth_getBalance', address(holder), 'latest'));
}

export async function simulate(provider, transaction, expectsBool = false) {
  const result = await request(provider, 'eth_call', transaction, 'latest');
  if (expectsBool && result !== '0x' && readWord(result) !== 1n) throw new Error('The token declined this transaction.');
  return BigInt(await request(provider, 'eth_estimateGas', transaction));
}

export async function prepareAgentPayment(provider, network, { id, token, amount, from, expectedRecipient }) {
  await assertChain(provider, network);
  const [{ recipient, id: validatedId }, details] = await Promise.all([
    resolveAgent(provider, network, id), tokenMetadata(provider, token)
  ]);
  if (expectedRecipient && address(expectedRecipient) !== recipient) throw new Error('The agent wallet changed or does not match the expected address. Review the payment again.');
  const value = units(amount, details.decimals);
  const sender = address(from);
  if (sender === recipient) throw new Error('Choose an agent with a different payment wallet.');
  if (await tokenBalance(provider, details.address, sender) < value) throw new Error('This wallet has insufficient ' + details.symbol + '.');
  const transaction = { from: sender, to: details.address, data: ABI.transfer + word(recipient) + word(value), value: '0x0' };
  const gas = await simulate(provider, transaction, true);
  const gasPrice = BigInt(await request(provider, 'eth_gasPrice'));
  const estimatedFee = gas * gasPrice;
  if (await gasBalance(provider, sender) < estimatedFee) throw new Error('This wallet needs ' + network.gasSymbol + ' for gas.');
  await assertChain(provider, network);
  return { id: validatedId, recipient, details, value, estimatedFee, transaction };
}

export async function allowance(provider, token, owner, spender) {
  return readWord(await call(provider, address(token), ABI.allowance + word(address(owner)) + word(address(spender))));
}

export function approval(token, owner, spender, value) {
  return { from: address(owner), to: address(token), data: ABI.approve + word(address(spender)) + word(value), value: '0x0' };
}

export async function quoteSwap(provider, network, value, source, target, slippageBps) {
  await assertChain(provider, network);
  const a = address(source);
  const b = address(target);
  const wrapped = address(network.wrapped);
  if (a === b || value <= 0n) throw new Error('Choose two different tokens and a positive amount.');
  if (![10, 50, 100, 200].includes(slippageBps)) throw new Error('Choose a supported slippage setting.');
  const paths = [[a, b]];
  if (a !== wrapped && b !== wrapped) paths.push([a, wrapped, b]);
  const results = await Promise.allSettled(paths.map(async path => {
    const data = await call(provider, network.router, ABI.amountsOut + word(value) + word(64) + word(path.length) + path.map(word).join(''));
    const offset = Number(readWord(data)) / 32;
    if (!Number.isSafeInteger(offset) || offset < 1 || readWord(data, offset) !== BigInt(path.length)) throw new Error('Invalid DEX quote.');
    const output = readWord(data, offset + path.length);
    return { path, output };
  }));
  const quotes = results.filter(result => result.status === 'fulfilled' && result.value.output > 0n).map(result => result.value);
  quotes.sort((left, right) => left.output < right.output ? 1 : left.output > right.output ? -1 : 0);
  if (!quotes.length) throw new Error('No available PancakeSwap V2 quote. Check the pair’s liquidity or try again.');
  const { path, output } = quotes[0];
  const minimum = output * BigInt(10_000 - slippageBps) / 10_000n;
  if (minimum === 0n) throw new Error('The quoted output is too small.');
  await assertChain(provider, network);
  return { path, output, minimum, value, deadline: Math.floor(Date.now() / 1000) + 300 };
}

export function swapTransaction(network, quote, holder) {
  const sender = address(holder);
  return {
    from: sender, to: network.router, value: '0x0',
    data: ABI.swap + word(quote.value) + word(quote.minimum) + word(160) + word(sender) + word(quote.deadline) + word(quote.path.length) + quote.path.map(word).join('')
  };
}

export function receiptAgentId(receipt, network, owner) {
  const topicOwner = '0x' + word(address(owner));
  const entry = (receipt.logs ?? []).find(log =>
    log.address.toLowerCase() === network.registry.toLowerCase() && log.topics.length === 4 &&
    log.topics[0].toLowerCase() === TRANSFER_TOPIC &&
    log.topics[1].toLowerCase() === '0x' + word(0) && log.topics[2].toLowerCase() === topicOwner
  );
  return entry ? BigInt(entry.topics[3]).toString() : null;
}

export function receiptConfirmsPayment(receipt, record) {
  const from = '0x' + word(address(record.account));
  const recipient = '0x' + word(address(record.recipient));
  return (receipt.logs ?? []).some(log =>
    log.address.toLowerCase() === record.token.toLowerCase() && log.topics.length === 3 &&
    log.topics[0].toLowerCase() === TRANSFER_TOPIC && log.topics[1].toLowerCase() === from &&
    log.topics[2].toLowerCase() === recipient && /^0x[\da-f]{64}$/i.test(log.data) &&
    BigInt(log.data) === BigInt(record.value)
  );
}
