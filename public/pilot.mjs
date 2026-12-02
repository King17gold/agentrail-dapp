import { checkout, offers } from './live-pilot.mjs';

export const pilot = Object.freeze({ checkout, offers });

export const sampleOffer = Object.freeze({
  agentId: 'atlas.ai',
  title: 'BNB Chain Agent Payments Brief',
  summary: 'A practical research brief on verifying an Agent ID, approving a BEP-20 payment, and checking the resulting receipt.',
  delivery: 'During the pilot, the seller delivers the report through a private channel agreed before payment.',
  amount: '1000000000000000000',
  demo: true
});
