# AgentRail

AgentRail lets a payer review a USDC request addressed to a Binance .ai Agent ID, connect a Binance Agentic Wallet session, submit the exact transfer, and track BNB Smart Chain confirmation. The seller can create request links in **Receive** and review them in **Requests**. The app keeps the existing Pay, Receive, Requests, and Activity pages.

## Local app

Use Node.js 20 or later from the repository folder:

```powershell
npm test
npm run build:web
npm start
```

The frontend build reads `WALLET_SERVICE_URL` and writes it to the generated `mobile/www/wallet-config.mjs`. The local page can render without a wallet service, but wallet connection requires the Render service.

## Services

The Supabase Edge Function `payment-requests` creates requests, resolves Agent IDs, tracks views, and checks submitted BNB Smart Chain transactions. Apply the latest migration in `supabase/migrations`, then deploy the function.

The Render service lives in `wallet-service`. It runs the Binance Agentic Wallet CLI for the payer’s own session. Each payer has an HttpOnly cookie and an AES-GCM-encrypted session snapshot stored in the Supabase `wallet_sessions` table. Configure these Render environment variables:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `SESSION_ENC_KEY` (at least 32 random characters)
- `BSC_RPC_URL` (optional; defaults to the public BNB Chain RPC)

Deploy the service using `render.yaml`. Set the Netlify build environment variable `WALLET_SERVICE_URL` to the service’s HTTPS origin, then publish the site. The service accepts browser requests only from `https://agentrailbsc.netlify.app`.

## Payment flow

The payer signs in once through the Binance App link and QR code. AgentRail does not receive a seed phrase or private key. For each payment, the service checks the request and expiry, then invokes the supported `baw wallet send` command with the exact USDC amount and resolved seller address. The recipient must be in the payer’s Binance App Address Book. A broadcast transaction is shown as **Submitted**; the request becomes **Confirmed** after the exact USDC transfer has three BNB Smart Chain confirmations. Reverted transactions become **Failed**.

Request links expire 24 hours after creation. A payment already submitted cannot be paid again from that request.
