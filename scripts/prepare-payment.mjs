import { parseArgs } from 'node:util';
import { NETWORKS, prepareAgentPayment, rpcProvider } from '../agent.mjs';

const help = 'Usage: node scripts/prepare-payment.mjs --chain 97 --id 1042 --from 0x… --token 0x… --amount 1.25 [--expect 0x…] [--rpc https://…]';
try {
  const { values } = parseArgs({ options: {
    chain: { type: 'string', default: '97' },
    id: { type: 'string' }, from: { type: 'string' }, token: { type: 'string' },
    amount: { type: 'string' }, expect: { type: 'string' }, rpc: { type: 'string' }, help: { type: 'boolean' }
  } });
  if (values.help) {
    console.log(help);
  } else {
    if (!values.id || !values.from || !values.token || !values.amount) throw new Error(help);
    const network = NETWORKS[values.chain];
    if (!network) throw new Error('Choose chain ID 97 (Testnet) or 56 (Mainnet).');
    const draft = await prepareAgentPayment(rpcProvider(values.rpc || network.rpc), network, {
      id: values.id, from: values.from, token: values.token, amount: values.amount, expectedRecipient: values.expect
    });
    console.log(JSON.stringify({
      status: 'unsigned', chainId: network.id, registry: network.registry, id: draft.id,
      recipient: draft.recipient, token: draft.details, amountBaseUnits: draft.value.toString(),
      estimatedFeeWei: draft.estimatedFee.toString(), transaction: { ...draft.transaction, chainId: network.hex }
    }, null, 2));
  }
} catch (error) {
  console.error(JSON.stringify({ error: String(error.message) }));
  process.exitCode = 1;
}
