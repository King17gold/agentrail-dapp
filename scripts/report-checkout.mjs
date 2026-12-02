import { createHash } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { CHAIN, normalizeOffer, offerTypedData, prepareCheckout, verifyDeployment,
  verifyListing, verifyReportReceipt, verifySeller } from '../public/checkout.mjs';
import { address, receiptAgentId, rpcProvider, units } from '../public/evm.mjs';
import { REGISTRY, USDC, hash } from '../public/checkout.mjs';

const [command, ...args] = process.argv.slice(2);
const commands = {
  seller: '--contract ADDRESS --offer seller.json --report REPORT.md',
  publish: '--contract ADDRESS --offer signed-offer.json',
  prepare: '--contract ADDRESS --offer signed-offer.json --buyer ADDRESS',
  receipt: '--contract ADDRESS --offer signed-offer.json --buyer ADDRESS --tx HASH'
};
const json = (value) => console.log(JSON.stringify(value, null, 2));
const configuration = new URL('../public/live-pilot.mjs', import.meta.url);

try {
  if (!Object.hasOwn(commands, command) || args.includes('--help')) {
    for (const [name, usage] of Object.entries(commands)) console.log('npm run checkout -- ' + name + ' ' + usage);
    process.exitCode = Object.hasOwn(commands, command) || command === '--help' ? 0 : 1;
  } else {
    const { values } = parseArgs({ args, options: {
      contract: { type: 'string' }, offer: { type: 'string' }, report: { type: 'string' },
      buyer: { type: 'string' }, tx: { type: 'string' }, rpc: { type: 'string' }
    } });
    if (!values.offer) throw new Error('Provide the offer JSON file with --offer.');
    const input = JSON.parse(await readFile(values.offer, 'utf8'));
    const contract = address(values.contract);
    const provider = rpcProvider(values.rpc || CHAIN.rpc);

    if (command === 'seller') {
      if (!values.report) throw new Error('Provide the private report file with --report.');
      await verifyDeployment(provider, contract);
      const mintTx = hash(input.mintTx);
      const mint = await provider.request({ method: 'eth_getTransactionReceipt', params: [mintTx] });
      if (!mint) throw new Error('Could not find the confirmed Agent ID mint receipt.');
      const agentTokenId = receiptAgentId(mint, { registry: REGISTRY }, address(input.payee));
      if (agentTokenId == null) throw new Error('The mint receipt does not show an Agent ID minted to that seller.');
      const reportHash = '0x' + createHash('sha256').update(await readFile(values.report)).digest('hex');
      const offer = normalizeOffer({ ...input, mintTx, agentTokenId, reportHash, amount: units('1', USDC.decimals).toString() }, false);
      if (Number(offer.expiresAt) <= Math.floor(Date.now() / 1000)) throw new Error('Choose a future offer expiry.');
      await verifySeller(provider, offer);
      const signatureRequest = { method: 'eth_signTypedData_v4', params: [offer.payee, JSON.stringify(offerTypedData(offer, contract))] };
      json({ offer, signatureRequest });
    } else if (command === 'publish') {
      const { offer } = await verifyListing(provider, contract, input);
      const data = { checkout: contract, offers: [offer] };
      const temporary = new URL('../public/live-pilot.mjs.tmp', import.meta.url);
      await writeFile(temporary, 'export const checkout = ' + JSON.stringify(data.checkout) + ';\nexport const offers = ' +
        JSON.stringify(data.offers, null, 2) + ';\n', { flag: 'wx' });
      await rename(temporary, configuration);
      json({ publishedLocally: true, checkout: contract, agentId: offer.agentId, reportHash: offer.reportHash });
    } else if (command === 'prepare') {
      json(await prepareCheckout(provider, contract, input, values.buyer));
    } else {
      json(await verifyReportReceipt(provider, contract, input, values.tx, values.buyer));
    }
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
