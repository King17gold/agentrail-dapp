import { NETWORKS, address, agentId, assertChain, prepareAgentPayment, units } from './public/evm.mjs';

export { NETWORKS, prepareAgentPayment, receiptConfirmsPayment, rpcProvider } from './public/evm.mjs';

// Supply this policy from operator-controlled configuration, outside the agent's prompts and tool arguments.
export function createAgentPayer(signer, { chainId, from, rules }) {
  const network = NETWORKS[chainId];
  if (!network) throw new Error('Choose BSC chain ID 97 or 56.');
  if (!Array.isArray(rules) || !rules.length) throw new Error('Configure at least one permitted payment.');
  const sender = address(from);
  const permitted = new Map();
  for (const rule of rules) {
    const id = agentId(rule.id);
    const token = address(rule.token);
    const key = id + ':' + token;
    if (permitted.has(key)) throw new Error('Duplicate agent and token policy rule.');
    if (typeof rule.maxAmount !== 'string') throw new Error('Use a decimal string for maxAmount.');
    units(rule.maxAmount, 36);
    permitted.set(key, { recipient: address(rule.recipient), maxAmount: rule.maxAmount });
  }

  let sending = false;
  return Object.freeze({
    async send({ id: inputId, token: inputToken, amount }) {
      if (sending) throw new Error('A payment request is already in progress.');
      if (typeof amount !== 'string') throw new Error('Use a decimal string for amount.');
      const id = agentId(inputId);
      const token = address(inputToken);
      const rule = permitted.get(id + ':' + token);
      if (!rule) throw new Error('This agent and token combination is outside the payment policy.');

      sending = true;
      try {
        const draft = await prepareAgentPayment(signer, network, {
          id, token, amount, from: sender, expectedRecipient: rule.recipient
        });
        if (draft.value > units(rule.maxAmount, draft.details.decimals)) throw new Error('The amount exceeds the per-payment limit.');
        const accounts = await signer.request({ method: 'eth_accounts' });
        if (!accounts?.some(account => account.toLowerCase() === sender)) throw new Error('The signer does not expose the policy wallet.');
        await assertChain(signer, network);
        const hash = await signer.request({ method: 'eth_sendTransaction', params: [{ ...draft.transaction, chainId: network.hex }] });
        if (!/^0x[\da-f]{64}$/i.test(hash)) throw new Error('Invalid transaction hash. Check the signer before retrying.');
        return { status: 'submitted', chainId: network.id, id, token, recipient: draft.recipient, amount, hash };
      } finally {
        sending = false;
      }
    }
  });
}
