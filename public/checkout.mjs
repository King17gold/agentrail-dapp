import {
  ABI, NETWORKS, address, allowance, approval, assertChain, gasBalance,
  receiptAgentId, receiptConfirmsPayment, simulate, tokenBalance, units
} from './evm.mjs';
import { keccak256 } from './keccak.mjs';

export const CHAIN = NETWORKS[56];
export const REGISTRY = '0x60b9262456de011f7d15a54cdd8c48baaa8b022f';
export const USDC = CHAIN.tokens.find(token => token.symbol === 'USDC');

export function offerAmount(priceUsdc = '1') {
  if (typeof priceUsdc !== 'string') throw new Error('Enter the USDC price as a decimal string.');
  return units(priceUsdc, USDC.decimals).toString();
}
const URI_ORIGIN = 'https://agentid.prd.space.id';
const DOMAIN = [
  { name: 'name', type: 'string' }, { name: 'version', type: 'string' },
  { name: 'chainId', type: 'uint256' }, { name: 'verifyingContract', type: 'address' }
];
const OFFER_FIELDS = [
  { name: 'payee', type: 'address' }, { name: 'agentTokenId', type: 'uint256' },
  { name: 'agentNameHash', type: 'bytes32' }, { name: 'reportHash', type: 'bytes32' },
  { name: 'amount', type: 'uint256' }, { name: 'expiresAt', type: 'uint64' }
];

const selector = signature => keccak256(signature).slice(0, 10);
const tuple = '(' + OFFER_FIELDS.map(field => field.type).join(',') + ')';
export const CHECKOUT_ABI = Object.freeze({
  ownerOf: selector('ownerOf(uint256)'), tokenURI: selector('tokenURI(uint256)'),
  registry: selector('agentID()'), token: selector('paymentToken()'),
  paid: selector('paid(address,bytes32,address)'),
  verify: selector('verifiedOffer(' + tuple + ',bytes)'),
  pay: selector('pay(' + tuple + ',bytes)'),
  receipt: keccak256('ReportPaid(bytes32,address,address,uint256,uint256,bytes32)')
});
const request = (provider, method, ...params) => provider.request({ method, params });
const call = (provider, to, data) => request(provider, 'eth_call', { to, data }, 'latest');

function integer(value, bits = 256) {
  if (typeof value !== 'string' || !/^(0|[1-9]\d{0,77})$/.test(value) ||
      BigInt(value) >= 1n << BigInt(bits)) throw new Error('Invalid integer in offer.');
  return value;
}

export function hash(value) {
  if (typeof value !== 'string' || !/^0x[0-9a-f]{64}$/i.test(value)) throw new Error('Enter a full 0x-prefixed hash.');
  return value.toLowerCase();
}

const word = value => BigInt(value).toString(16).padStart(64, '0');
const dataWord = (data, index = 0) => hash('0x' + data.slice(2 + 64 * index, 66 + 64 * index));
function resultAddress(data) {
  const result = dataWord(data);
  if (!/^0x0{24}/.test(result)) throw new Error('Invalid address response from BSC.');
  return address('0x' + result.slice(26));
}

export function normalizeAgentName(input) {
  const name = String(input ?? '').trim().toLowerCase();
  if (!/^[a-z0-9]{1,63}\.ai$/.test(name)) throw new Error('Enter an exact .ai Agent ID, such as atlas.ai.');
  return name;
}

export function checkoutLink(agentId, from) {
  const here = new URL(from);
  here.hash = 'pay/' + normalizeAgentName(agentId);
  return here;
}

export function inputAgentName(input, from) {
  const text = String(input ?? '').trim();
  if (!/^https?:\/\//i.test(text)) return normalizeAgentName(text);
  const link = new URL(text);
  const base = new URL(from);
  if (link.origin !== base.origin || link.pathname !== base.pathname || link.search !== base.search ||
      link.username || link.password || !link.hash.startsWith('#pay/')) {
    throw new Error('Paste a payment link from this AgentRail site.');
  }
  return normalizeAgentName(link.hash.slice(5));
}

export function normalizeOffer(input, requireSignature = true) {
  const agentId = normalizeAgentName(input.agentId);
  const amount = integer(input.amount);
  const expiresAt = integer(input.expiresAt, 64);
  const reportHash = hash(input.reportHash);
  const signature = input.signature?.toLowerCase() ?? '';
  if (requireSignature && !/^0x[0-9a-f]{130}$/.test(signature)) throw new Error('An EIP-712 seller signature is required.');
  if (amount === '0' || reportHash === '0x' + '0'.repeat(64)) throw new Error('Offer amount and report hash must be nonzero.');
  const text = (value, limit) => {
    if (typeof value !== 'string' || !value.trim() || value.length > limit || /\p{C}/u.test(value)) {
      throw new Error('Invalid listing text.');
    }
    return value.trim();
  };
  return {
    agentId, payee: address(input.payee), agentTokenId: integer(input.agentTokenId),
    agentNameHash: keccak256(agentId), reportHash, amount, expiresAt,
    mintTx: hash(input.mintTx), signature, title: text(input.title, 90),
    summary: text(input.summary, 380), delivery: text(input.delivery, 250)
  };
}

export function offerTypedData(offer, checkout) {
  const message = Object.fromEntries(OFFER_FIELDS.map(({ name }) => [name, offer[name]]));
  return {
    types: { EIP712Domain: DOMAIN, Offer: OFFER_FIELDS },
    domain: { name: 'AgentRail', version: '1', chainId: CHAIN.id, verifyingContract: address(checkout) },
    primaryType: 'Offer', message
  };
}

function offerWords(offer) {
  return word(offer.payee) + word(offer.agentTokenId) + hash(offer.agentNameHash).slice(2) +
    hash(offer.reportHash).slice(2) + word(offer.amount) + word(offer.expiresAt);
}

export function offerCall(offer, action) {
  if (!['pay', 'verify'].includes(action)) throw new Error('Unrecognized offer operation.');
  const signature = offer.signature.slice(2);
  if (!/^[0-9a-f]{130}$/i.test(signature)) throw new Error('Invalid seller signature bytes.');
  return CHECKOUT_ABI[action] + offerWords(offer) + word(7 * 32) + word(65) + signature.padEnd(6 * 32, '0');
}

export function offerDigest(offer, checkout) {
  const domain = keccak256(Uint8Array.from((keccak256(
    'EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)'
  ).slice(2) + keccak256('AgentRail').slice(2) + keccak256('1').slice(2) + word(CHAIN.id) + word(address(checkout)))
    .match(/../g), byte => Number.parseInt(byte, 16)));
  const payload = keccak256(Uint8Array.from((keccak256(
    'Offer(' + OFFER_FIELDS.map(({ name, type }) => type + ' ' + name).join(',') + ')'
  ).slice(2) + offerWords(offer)).match(/../g), byte => Number.parseInt(byte, 16)));
  return keccak256(Uint8Array.from(('1901' + domain.slice(2) + payload.slice(2)).match(/../g), byte => Number.parseInt(byte, 16)));
}

function abiString(data) {
  if (BigInt(dataWord(data)) !== 32n) throw new Error('Unexpected Agent ID metadata.');
  const size = Number(BigInt(dataWord(data, 1)));
  if (!Number.isSafeInteger(size) || size < 1 || size > 512 || data.length < 130 + size * 2) {
    throw new Error('Unexpected Agent ID metadata.');
  }
  const encoded = data.slice(130, 130 + size * 2);
  if (!/^[0-9a-f]+$/i.test(encoded)) throw new Error('Unexpected Agent ID metadata.');
  return new TextDecoder('utf-8', { fatal: true }).decode(
    Uint8Array.from(encoded.match(/../g), byte => Number.parseInt(byte, 16))
  );
}

function verifyAgentNameUri(agentId, uri) {
  const label = agentId.slice(0, -3);
  const metadata = new URL(abiString(uri));
  if (metadata.origin !== URI_ORIGIN || metadata.username || metadata.password || metadata.search || metadata.hash ||
      !['/metadata/' + label + '.json', '/metadata/' + agentId + '.json'].includes(metadata.pathname)) {
    throw new Error('The official Agent ID metadata does not confirm this .ai name.');
  }
}

export async function resolveAgentId(provider, input) {
  const agentId = normalizeAgentName(input);
  await assertChain(provider, CHAIN);
  const tokenId = keccak256(agentId.slice(0, -3));
  const [owner, uri] = await Promise.all([
    call(provider, REGISTRY, CHECKOUT_ABI.ownerOf + tokenId.slice(2)),
    call(provider, REGISTRY, CHECKOUT_ABI.tokenURI + tokenId.slice(2))
  ]).catch(error => {
    if (/revert/i.test(error.message)) throw new Error('No matching Binance Agent ID was found on BSC.');
    throw error;
  });
  verifyAgentNameUri(agentId, uri);
  return { agentId, agentTokenId: BigInt(tokenId).toString(), wallet: resultAddress(owner) };
}

export async function readWalletBalance(provider, input) {
  const identity = /^0x/i.test(input) ? { wallet: address(input) } : await resolveAgentId(provider, input);
  await assertChain(provider, CHAIN);
  const [usdc, bnb] = await Promise.all([
    tokenBalance(provider, USDC.address, identity.wallet),
    gasBalance(provider, identity.wallet)
  ]);
  await assertChain(provider, CHAIN);
  return { ...identity, usdc: usdc.toString(), bnb: bnb.toString() };
}

export async function prepareAgentTransfer(provider, { buyer, recipient, priceUsdc }) {
  const payer = address(buyer);
  const value = offerAmount(priceUsdc);
  const { agentId, wallet: payee } = await resolveAgentId(provider, recipient);
  if (payer === payee) throw new Error('Choose a different Agent ID to send a payment.');
  const [credential, balance, bnb] = await Promise.all([
    call(provider, REGISTRY, ABI.balance + word(payer)),
    tokenBalance(provider, USDC.address, payer),
    gasBalance(provider, payer)
  ]);
  if (BigInt(dataWord(credential)) === 0n) throw new Error('Use your Binance Agentic Wallet address that holds a .ai Agent ID.');
  if (balance < BigInt(value)) throw new Error('This wallet has insufficient USDC on BNB Smart Chain.');
  const transaction = { from: payer, to: USDC.address.toLowerCase(), data: ABI.transfer + word(payee) + word(value), value: '0x0' };
  const [gas, gasPrice] = await Promise.all([simulate(provider, transaction, true), request(provider, 'eth_gasPrice')]);
  const fee = gas * BigInt(gasPrice);
  if (fee > bnb) throw new Error('This wallet needs BNB to pay gas.');
  await assertChain(provider, CHAIN);
  return { step: 'transfer', payer, payee, agentId, amount: value, estimatedFeeWei: fee.toString(),
    transaction, preview: previewCommand(transaction) };
}

export async function verifySeller(provider, offer) {
  const [mint, owner, uri] = await Promise.all([
    request(provider, 'eth_getTransactionReceipt', offer.mintTx),
    call(provider, REGISTRY, CHECKOUT_ABI.ownerOf + word(offer.agentTokenId)),
    call(provider, REGISTRY, CHECKOUT_ABI.tokenURI + word(offer.agentTokenId))
  ]);
  if (!mint || Number(mint.status) !== 1 || mint.transactionHash?.toLowerCase() !== offer.mintTx ||
      receiptAgentId(mint, { registry: REGISTRY }, offer.payee) !== offer.agentTokenId || resultAddress(owner) !== offer.payee) {
    throw new Error('The official Agent ID mint and current owner must match the seller.');
  }
  verifyAgentNameUri(offer.agentId, uri);
}

export async function verifyDeployment(provider, checkout) {
  const contract = address(checkout);
  await assertChain(provider, CHAIN);
  const [code, registry, token] = await Promise.all([
    request(provider, 'eth_getCode', contract, 'latest'),
    call(provider, contract, CHECKOUT_ABI.registry),
    call(provider, contract, CHECKOUT_ABI.token)
  ]);
  if (typeof code !== 'string' || !/^0x(?:[0-9a-f]{2})+$/i.test(code) ||
      resultAddress(registry) !== REGISTRY || resultAddress(token) !== USDC.address.toLowerCase()) {
    throw new Error('The checkout deployment does not match the BSC pilot configuration.');
  }
  return contract;
}

export async function verifyListing(provider, checkout, input) {
  const offer = normalizeOffer(input);
  const contract = await verifyDeployment(provider, checkout);
  const expected = offerDigest(offer, contract);
  const [, onchain] = await Promise.all([
    verifySeller(provider, offer),
    call(provider, contract, offerCall(offer, 'verify'))
  ]);
  if (dataWord(onchain) !== expected) throw new Error('The checkout rejected the offer digest.');
  return { offer, contract, digest: expected };
}

export function previewCommand(transaction) {
  if (!/^0x(?:[0-9a-f]{2})+$/i.test(transaction.data) || transaction.value !== '0x0') {
    throw new Error('Invalid contract call for Binance preview.');
  }
  return ['baw', 'contract-call', 'preview', '--binanceChainId', String(CHAIN.id),
    '--from', address(transaction.from), '--to', address(transaction.to), '--value', '0',
    '--inputData', transaction.data, '--json'];
}

export async function prepareCheckout(provider, checkout, input, buyer) {
  const payer = address(buyer);
  const { offer, contract, digest } = await verifyListing(provider, checkout, input);
  if (payer === offer.payee) throw new Error('Use a different Agent ID holder wallet as the buyer.');
  const [credential, paid, allowed, balance] = await Promise.all([
    call(provider, REGISTRY, ABI.balance + word(payer)),
    call(provider, contract, CHECKOUT_ABI.paid + word(offer.payee) + offer.reportHash.slice(2) + word(payer)),
    allowance(provider, USDC.address, payer, contract),
    tokenBalance(provider, USDC.address, payer)
  ]);
  if (BigInt(dataWord(credential)) === 0n) throw new Error('The buyer must use a wallet that holds a Binance .ai Agent ID.');
  if (BigInt(dataWord(paid)) !== 0n) throw new Error('This wallet has already paid for this report.');
  const amount = BigInt(offer.amount);
  if (balance < amount) throw new Error('The buyer has insufficient USDC on BNB Smart Chain.');
  const step = allowed === amount ? 'pay' : allowed === 0n ? 'approve' : 'reset';
  const transaction = step === 'pay' ?
    { from: payer, to: contract, data: offerCall(offer, 'pay'), value: '0x0' } :
    approval(USDC.address, payer, contract, step === 'reset' ? 0n : amount);
  const [gas, gasPrice, bnb] = await Promise.all([
    simulate(provider, transaction, step !== 'pay'),
    request(provider, 'eth_gasPrice'), gasBalance(provider, payer)
  ]);
  const fee = gas * BigInt(gasPrice);
  if (fee > bnb) throw new Error('The buyer needs BNB for gas.');
  await assertChain(provider, CHAIN);
  return { step, payer, payee: offer.payee, agentId: offer.agentId, checkout: contract, digest,
    amount: offer.amount, estimatedFeeWei: fee.toString(), transaction, preview: previewCommand(transaction) };
}

export async function verifyReportReceipt(provider, checkout, input, transactionHash, buyer) {
  const offer = normalizeOffer(input);
  const payer = address(buyer);
  const tx = hash(transactionHash);
  const contract = await verifyDeployment(provider, checkout);
  const receipt = await request(provider, 'eth_getTransactionReceipt', tx);
  if (!receipt) throw new Error('Payment receipt is pending. Check the hash and try again after it confirms.');
  if (Number(receipt.status) !== 1 || receipt.transactionHash?.toLowerCase() !== tx ||
      receipt.from?.toLowerCase() !== payer || receipt.to?.toLowerCase() !== contract || payer === offer.payee) {
    throw new Error('This is not a successful AgentRail checkout from that buyer.');
  }
  const digest = offerDigest(offer, contract);
  const eventData = '0x' + word(offer.agentTokenId) + word(offer.amount) + digest.slice(2);
  const matches = (receipt.logs ?? []).some(log => !log.removed && log.address?.toLowerCase() === contract &&
    log.topics?.length === 4 && log.topics[0].toLowerCase() === CHECKOUT_ABI.receipt &&
    log.topics[1].toLowerCase() === offer.reportHash &&
    log.topics[2].toLowerCase() === '0x' + word(payer) &&
    log.topics[3].toLowerCase() === '0x' + word(offer.payee) &&
    log.data?.toLowerCase() === eventData);
  if (!matches || !receiptConfirmsPayment(receipt, {
    account: payer, recipient: offer.payee, token: USDC.address, value: offer.amount
  })) throw new Error('The receipt is missing the exact report payment and USDC transfer.');
  return { hash: tx, payer, payee: offer.payee, agentId: offer.agentId, title: offer.title,
    reportHash: offer.reportHash, amount: offer.amount, chainId: CHAIN.id, checkout: contract };
}
