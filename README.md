# AgentRail

AgentRail lets a payer review a USDC request addressed to a Binance .ai Agent ID, connect a Binance Agentic Wallet session, pay the exact amount through the AgentRailPay contract on BNB Smart Chain, and track BNB Smart Chain confirmation. The seller can create request links in **Receive** and review them in **Requests**. The app keeps the existing Pay, Receive, Requests, and Activity pages.

## Local app

Use Node.js 20 or later from the repository folder:

```powershell
npm test
npm run build:web
npm start
```

The web frontend calls the wallet service through the same-origin `/wallet/*` Netlify proxy (see `netlify.toml`), so the session cookie is first-party and survives page refreshes. Native builds can set `WALLET_SERVICE_URL`, which the build writes to the generated `mobile/www/wallet-config.mjs`; leave it empty for the web build. Wallet connection requires the Render service.

## Services

The Supabase Edge Function `payment-requests` creates requests, resolves Agent IDs, tracks views, and checks submitted BNB Smart Chain transactions. Apply the latest migration in `supabase/migrations`, then deploy the function.

The Render service lives in `wallet-service`. It runs the Binance Agentic Wallet CLI for the payer’s own session. Each payer has an HttpOnly cookie and an AES-GCM-encrypted session snapshot stored in the Supabase `wallet_sessions` table. Configure these Render environment variables:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `SESSION_ENC_KEY` (at least 32 random characters)
- `BSC_RPC_URL` (optional; defaults to the public BNB Chain RPC)
- `AGENTRAIL_PAY_CONTRACT` (optional; defaults to the deployed AgentRailPay address)

Deploy the service using `render.yaml`. Point the `/wallet/*` rewrite in `netlify.toml` at the service’s HTTPS origin, then publish the site. The service accepts browser requests only from `https://agentrailbsc.netlify.app`.

## Smart contract: AgentRailPay (BNB Smart Chain mainnet)

- Address: `0x8e389F7a046104aCAe8C221682b2A1C2D575bE34`
- BscScan (verified source): https://bscscan.com/address/0x8e389F7a046104aCAe8C221682b2A1C2D575bE34#code
- Source: [`contracts/AgentRailPay.sol`](contracts/AgentRailPay.sol), tests in [`test/AgentRailPay.t.sol`](test/AgentRailPay.t.sol) (unit tests plus a BSC mainnet fork test with real USDC).
- Constructor: USDC `0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d` (18 decimals), Binance Agent ID registry `0x60B9262456de011f7D15A54cDd8C48BaAa8B022f` ("SPACE ID Agent ID").

`pay(bytes32 requestId, address payee, uint256 amount)` moves USDC with `transferFrom(payer -> payee)` in one step. The contract never holds funds, has no owner, no admin functions and no upgrade path. Each `(requestId, payee, amount)` can be paid once, and every payment emits `Paid(requestId, payer, payee, amount, payerHasAgentId)`.

### Agent ID usage

- Sellers are addressed by their Binance Agent ID (`name.ai`). AgentRail resolves the name on-chain through the official Agent ID registry (`ownerOf` plus the official metadata URI) to get the payee address.
- Payers pay from their Binance Agentic Wallet, the wallet behind their Agent ID. The contract checks the Agent ID registry at payment time and records `payerHasAgentId` in the `Paid` event, so every on-chain payment shows whether it came from an Agent ID holder.

## Payment flow

1. The seller creates a request in **Receive** for their Agent ID and an exact USDC amount, and shares the link.
2. The payer opens the link and connects their Binance Agentic Wallet once (Binance App link or QR, then the 6-character pairing code). AgentRail never receives a seed phrase or private key. The session is stored encrypted and reused until it expires.
3. The payer presses **Pay**. The wallet service uses Binance Agentic Wallet Developer Mode contract calls (preview, risk check, then execute):
   - if the USDC allowance for AgentRailPay is lower than the amount, it approves exactly the amount and waits for that transaction;
   - it calls `AgentRailPay.pay(requestId, payee, amount)`, where `requestId` is the request UUID's 16 bytes, left-aligned in a `bytes32`.
4. The request shows **Submitted** with the BscScan link, then **Confirmed** once the receipt contains the exact USDC transfer from the payer to the payee and has three confirmations. Reverted transactions become **Failed**.

Developer Mode must be on in the payer's Binance App (Agentic Wallet > Settings > Developer Mode). Previews with a blocking risk are not executed. Request links expire 24 hours after creation, and a submitted request cannot be paid again.

The wallet service reads the contract address from `AGENTRAIL_PAY_CONTRACT` (defaults to the address above).
