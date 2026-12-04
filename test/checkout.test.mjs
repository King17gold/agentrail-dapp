import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ABI, ZERO } from '../public/evm.mjs';
import { keccak256 } from '../public/keccak.mjs';
import {
  CHECKOUT_ABI, REGISTRY, USDC, checkoutLink, inputAgentName, normalizeOffer,
  offerAmount, offerCall, offerDigest, offerTypedData, prepareAgentTransfer, prepareCheckout,
  readWalletBalance, resolveAgentId, verifyReportReceipt, verifySeller
} from '../public/checkout.mjs';

const seller = '0x' + '1'.repeat(40);
const buyer = '0x' + '2'.repeat(40);
const checkout = '0x' + '3'.repeat(40);
const tx = '0x' + '4'.repeat(64);
const mintTx = '0x' + '5'.repeat(64);
const reportHash = '0x' + '6'.repeat(64);
const amount = 1000000000000000000n;
const offer = normalizeOffer({
  agentId: 'atlas.ai', payee: seller, agentTokenId: '9876', mintTx, reportHash, amount: amount.toString(),
  expiresAt: '1893456000', signature: '0x' + '7'.repeat(130), title: 'AI research brief',
  summary: 'A summary.', delivery: 'Private delivery.'
});
const word = value => BigInt(value).toString(16).padStart(64, '0');
const encoded = value => '0x' + word(value);
const transferTopic = keccak256('Transfer(address,address,uint256)');

const mint = {
  status: '0x1', transactionHash: mintTx,
  logs: [{ address: REGISTRY, topics: [transferTopic, encoded(ZERO), encoded(seller), encoded(offer.agentTokenId)] }]
};
const report = {
  status: '0x1', transactionHash: tx, from: buyer, to: checkout,
  logs: [
    { address: checkout, topics: [CHECKOUT_ABI.receipt, reportHash, encoded(buyer), encoded(seller)],
      data: '0x' + word(offer.agentTokenId) + word(amount) + offerDigest(offer, checkout).slice(2) },
    { address: USDC.address, topics: [transferTopic, encoded(buyer), encoded(seller)], data: encoded(amount) }
  ]
};

function rpc(params = {}) {
  const calls = [];
  const provider = {
    async request({ method, params: args = [] }) {
      calls.push({ method, args });
      if (method === 'eth_chainId') return params.chain || '0x38';
      if (method === 'eth_getCode') return '0x6000';
      if (method === 'eth_getTransactionReceipt') return args[0] === mintTx ? mint :
        (Object.hasOwn(params, 'receipt') ? params.receipt : report);
      if (method === 'eth_getBalance') return params.bnb ?? '0x1000000000000000';
      if (method === 'eth_gasPrice') return '0x3b9aca00';
      if (method === 'eth_estimateGas') return '0x10000';
      assert.equal(method, 'eth_call');
      const { to, data } = args[0];
      const selector = data.slice(0, 10);
      if (selector === CHECKOUT_ABI.registry) return encoded(REGISTRY);
      if (selector === CHECKOUT_ABI.token) return encoded(USDC.address);
      if (selector === CHECKOUT_ABI.ownerOf) return encoded(params.owner || seller);
      if (selector === CHECKOUT_ABI.tokenURI) {
        const uri = Buffer.from(params.uri || 'https://agentid.prd.space.id/metadata/atlas.json');
        return '0x' + word(32) + word(uri.length) + uri.toString('hex').padEnd(Math.ceil(uri.length / 32) * 64, '0');
      }
      if (selector === CHECKOUT_ABI.verify) {
        if (params.signatureRejected) throw new Error('Execution reverted');
        return offerDigest(offer, checkout);
      }
      if (selector === CHECKOUT_ABI.paid) return encoded(params.paid ?? 0);
      if (selector === ABI.balance) return encoded(to === REGISTRY ? params.holds ?? 1 : params.usdc ?? amount * 2n);
      if (selector === ABI.allowance) return encoded(params.allowance ?? 0);
      if (selector === ABI.approve) return encoded(1);
      if (selector === ABI.transfer) return encoded(1);
      if (selector === CHECKOUT_ABI.pay) return '0x';
      assert.fail('Unexpected calldata ' + data);
    }
  };
  return { provider, calls };
}

test('Ethereum hashes and standard ERC-721 selectors match known vectors', () => {
  assert.equal(keccak256(''), '0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470');
  assert.equal(keccak256('abc'), '0x4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45');
  assert.equal(CHECKOUT_ABI.ownerOf, '0x6352211e');
  assert.equal(CHECKOUT_ABI.tokenURI, '0xc87b56dd');
});

test('typed ID and shared payment links resolve to the same opt-in offer', () => {
  const here = 'https://example.github.io/AgentRail/';
  const link = checkoutLink('Atlas.AI', here);
  assert.equal(inputAgentName(' Atlas.AI ', here), inputAgentName(link.href, here));
  for (const other of ['https://example.org/#pay/atlas.ai', 'https://example.github.io/Other/#pay/atlas.ai', 'bad.eth']) {
    assert.throws(() => inputAgentName(other, here));
  }
});

test('seller prices use exact USDC base units and keep older one-USDC drafts compatible', () => {
  assert.equal(offerAmount(), '1000000000000000000');
  assert.equal(offerAmount('2.500000000000000001'), '2500000000000000001');
  for (const value of [2.5, '0', '-2', '2e3', '0.0000000000000000001']) {
    assert.throws(() => offerAmount(value));
  }
  const updated = { ...offer, amount: offerAmount('2.50') };
  assert.equal(offerTypedData(updated, checkout).message.amount, '2500000000000000000');
  assert.notEqual(offerDigest(updated, checkout), offerDigest(offer, checkout));
});

test('reads BSC USDC and gas balances by address or verified Agent ID', async () => {
  assert.deepEqual(await readWalletBalance(rpc().provider, 'Atlas.ai'), {
    agentId: 'atlas.ai', agentTokenId: BigInt(keccak256('atlas')).toString(), wallet: seller,
    usdc: (amount * 2n).toString(), bnb: BigInt('0x1000000000000000').toString()
  });
  assert.equal((await readWalletBalance(rpc().provider, buyer)).wallet, buyer);
  assert.equal((await resolveAgentId(rpc().provider, 'atlas.ai')).agentTokenId, BigInt(keccak256('atlas')).toString());
  await assert.rejects(readWalletBalance(rpc({ chain: '0x61' }).provider, buyer), /Mainnet/);
});

test('direct payment targets the verified recipient and prepares a preview without broadcasting', async () => {
  const { provider, calls } = rpc();
  const payment = { buyer, recipient: 'atlas.ai', priceUsdc: '1.25' };
  const prepared = await prepareAgentTransfer(provider, payment);
  assert.equal(prepared.step, 'transfer');
  assert.equal(prepared.payee, seller);
  assert.equal(prepared.transaction.to, USDC.address.toLowerCase());
  assert.equal(prepared.transaction.data, ABI.transfer + word(seller) + word(1250000000000000000n));
  assert.equal(prepared.preview[2], 'preview');
  assert.ok(calls.every(call => call.method !== 'eth_sendTransaction'));
  await assert.rejects(prepareAgentTransfer(rpc({ usdc: amount }).provider, payment), /insufficient USDC/);
  await assert.rejects(prepareAgentTransfer(rpc({ bnb: '0x0' }).provider, payment), /needs BNB/);
  await assert.rejects(prepareAgentTransfer(rpc({ holds: 0 }).provider, payment), /holds a .ai/);
});

test('wallet request binds the seller, report, amount, expiry, chain and checkout', () => {
  const signed = offerTypedData(offer, checkout);
  assert.deepEqual(signed.domain, { name: 'AgentRail', version: '1', chainId: 56, verifyingContract: checkout });
  assert.equal(signed.message.agentNameHash, keccak256('atlas.ai'));
  assert.notEqual(offerDigest(offer, checkout), offerDigest({ ...offer, amount: '5' }, checkout));
  assert.notEqual(offerDigest(offer, checkout), offerDigest(offer, seller));
  const calldata = offerCall(offer, 'pay');
  assert.equal(calldata.length, 10 + 11 * 64);
  assert.equal(calldata.slice(10 + 6 * 64, 10 + 7 * 64), word(224));
  assert.equal(calldata.slice(10 + 7 * 64, 10 + 8 * 64), word(65));
});

test('seller verification requires both wallet ownership and the exact official name URI', async () => {
  await verifySeller(rpc().provider, offer);
  await assert.rejects(verifySeller(rpc({ owner: buyer }).provider, offer), /owner/);
  await assert.rejects(verifySeller(rpc({ uri: 'https://example.org/metadata/atlas.json' }).provider, offer), /name/);
  await assert.rejects(verifySeller(rpc({ uri: 'https://agentid.prd.space.id/metadata/other.json' }).provider, offer), /name/);
});

test('only an exact allowance produces a payment preview and the helper cannot broadcast', async () => {
  for (const [allowance, action, value] of [[0n, 'approve', amount], [amount + 1n, 'reset', 0n], [amount, 'pay', amount]]) {
    const { provider, calls } = rpc({ allowance });
    const prepared = await prepareCheckout(provider, checkout, offer, buyer);
    assert.equal(prepared.step, action);
    assert.deepEqual(prepared.preview.slice(0, 5), ['baw', 'contract-call', 'preview', '--binanceChainId', '56']);
    assert.equal(prepared.transaction.to, action === 'pay' ? checkout : USDC.address.toLowerCase());
    if (action !== 'pay') assert.equal(prepared.transaction.data, ABI.approve + word(checkout) + word(value));
    assert.ok(calls.every(call => call.method !== 'eth_sendTransaction'));
  }
});

test('blocks wrong network, nonholders, duplicate purchases, rejected signatures and self-payment', async () => {
  for (const [options, reason] of [
    [{ chain: '0x61' }, /Mainnet/], [{ holds: 0 }, /Agent ID/], [{ paid: 1 }, /already paid/],
    [{ signatureRejected: true }, /reverted/]
  ]) await assert.rejects(prepareCheckout(rpc(options).provider, checkout, offer, buyer), reason);
  await assert.rejects(prepareCheckout(rpc().provider, checkout, offer, seller), /different/);
});

test('only the exact report settlement plus USDC transfer verifies as paid', async () => {
  const receipt = await verifyReportReceipt(rpc().provider, checkout, offer, tx, buyer);
  assert.equal(receipt.hash, tx);
  for (const [value, reason] of [
    [null, /pending/], [{ ...report, status: '0x0' }, /successful/],
    [{ ...report, logs: [report.logs[0]] }, /missing/],
    [{ ...report, logs: [report.logs[0], { ...report.logs[1], data: encoded(amount - 1n) }] }, /missing/],
    [{ ...report, logs: [{ ...report.logs[0], removed: true }, report.logs[1]] }, /missing/]
  ]) await assert.rejects(verifyReportReceipt(rpc({ receipt: value }).provider, checkout, offer, tx, buyer), reason);
});
