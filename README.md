# AgentRail

AgentRail is a non-custodial wallet for BEP-20 payments to ERC-8004 agents and token swaps on BNB Smart Chain. It opens in preview mode with BSC Testnet selected. All sample agents, balances, quotes, and activity are fictional.

## Run the wallet

Use Node.js 20 or newer. From the folder containing this README, run:

```powershell
node server.mjs
```

Open [http://127.0.0.1:4173/](http://127.0.0.1:4173/). You can try a sample payment to agent `1042` for `1.25 USDT`. Use a regular browser with a BSC-compatible wallet extension for live signing. AgentRail never needs a seed phrase or private key.

1. Connect your wallet on **BSC Testnet**. Add a BEP-20 test token using its contract address and fund your wallet with tBNB for gas. [BNB Chain faucet](https://www.bnbchain.org/en/testnet-faucet)
2. In **Agent directory**, enter a registered ID for the selected network. You can also register an identity from a recipient wallet. After confirmation, the assigned ID appears in that wallet’s AgentRail activity.
3. In **Send payment**, enter an agent ID, token and amount. Verify the full recipient address in the review dialog, then sign in your wallet. For an end-to-end test, use two separate testnet accounts.
4. In **Swap**, select two tracked tokens with PancakeSwap V2 liquidity. Review the quote and minimum output. If the router needs an allowance, confirm the exact-amount approval and review the swap again after it settles.
5. Switch to **BSC Mainnet** in the network menu when ready to use real assets. Agent IDs are scoped to their network and identity registry.

## Connect an AI agent

For an unsigned transaction and a gas estimate, run the command below with real addresses and a registered ID. It reads from the selected chain, validates available balances, simulates the transfer and prints JSON for an external signer.

```powershell
node scripts/prepare-payment.mjs --chain 97 --id 1042 --from PAYER_ADDRESS --token TOKEN_CONTRACT --amount 1.25 --expect KNOWN_AGENT_WALLET
```

`--expect` pins the recipient to an address you have independently confirmed. Use `--rpc` to specify a different read RPC. The output includes the network, token, full recipient and unsigned transaction.

For agent-driven signing, provide an EIP-1193 signer from your wallet infrastructure and construct the tool with operator-controlled rules.

```js
import { createAgentPayer } from './agent.mjs';

const payer = createAgentPayer(signer, {
  chainId: 97,
  from: payerAddress,
  rules: [{ id: '1042', token: tokenAddress, recipient: knownAgentWallet, maxAmount: '2.50' }]
});

// Expose only this method and its narrow input to your agent.
const result = await payer.send({ id: '1042', token: tokenAddress, amount: '1.25' });
```

The rule is scoped to a chain, payer, agent ID, pinned recipient and token contract. The limit is per payment. Use the external signer for custody, cumulative spend controls, idempotency and any required approvals. On success the tool returns a submitted transaction hash. Check its receipt before recording settlement and before retrying an uncertain submission.

## Install on Android or iPhone

The same wallet runs as an installable web app. Use an HTTPS deployment of this project.

- **Android** — Open the published URL in Chrome and choose **Install app** from AgentRail or the browser menu.
- **iPhone** — Open the URL in Safari. Tap **Share**, choose **Add to Home Screen**, turn on **Open as Web App** if shown, and tap **Add**. [Apple installation guide](https://support.apple.com/guide/iphone/turn-a-website-into-an-app-iph42ab2f3a7/ios)
- **Signing on mobile** — Tap **Connect wallet → Open in MetaMask**. Check the HTTPS site address and continue the live payment or swap inside MetaMask’s mobile browser. The installed app and wallet browser have separate local activity and settings. [MetaMask mobile deeplinks](https://docs.metamask.io/metamask-connect/evm/guides/metamask-exclusive/use-deeplinks/)

### Publish on GitHub Pages

1. Push this folder to a GitHub repository. In **Settings → Pages**, set **Source** to **GitHub Actions**.
2. Run **Actions → Publish mobile web app → Run workflow**. The run’s `github-pages` deployment shows the HTTPS URL.
3. Set the repository Actions variable `AGENTRAIL_PUBLIC_URL` to that URL before building native packages. This is the address they will open in MetaMask. Using a custom host is also supported. Run `npm run build:web` and publish the contents of `mobile/www` over HTTPS.

[GitHub Pages publishing sources](https://docs.github.com/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

### Native builds

**Build Android and iOS** runs on pushes to `main`, version tags, and manual dispatches. Its artifacts include a debug-signed Android APK for device testing and an iOS Simulator ZIP for macOS. Pushing a `v*` tag also publishes the Android APK to a GitHub prerelease. The preview APK uses a debug key. Use a stable distribution signing key before releasing updates to Android users.

For local builds, run `npm run build:web` from the project root after setting `AGENTRAIL_PUBLIC_URL` in your shell. Enter `mobile` and run `npm install` there. On Android, run `npx cap add android`, then `npx cap open android` and build an APK in Android Studio. On macOS, run `npx cap add ios`, then `npx cap open ios`.

For a native iPhone release, set the correct bundle ID and Apple Developer team in Xcode, configure signing, and archive the project. Distribute the signed build through TestFlight or the App Store from Xcode. The simulator ZIP runs only in the simulator. [Apple distribution guide](https://developer.apple.com/documentation/xcode/distributing-your-app-for-beta-testing-and-releases)

## Scope

- Transfers call the selected BEP-20 token contract directly. BNB or tBNB is used for gas. AgentRail re-resolves the recipient before requesting a signature. The signed transaction pays the exact reviewed address, even if the registry changes after signing.
- An agent ID identifies a registry record and its current payment address. Independently confirm that the record belongs to the intended recipient. An ID with an unset payment wallet cannot receive through this flow.
- **Unverified** in Activity means the receipt lacked the expected transfer or registration event. For payments, use standard BEP-20 tokens that transfer the exact amount. Activity covers transactions initiated in this browser for the connected account and network.
- Swaps use PancakeSwap V2 and compare direct pools with paths through WBNB. Token pairs need liquidity on the selected network. The UI shows balances in token units when live since it does not use a fiat price feed.

[BNB Chain network configuration](https://docs.bnbchain.org/bnb-smart-chain/developers/json_rpc/json-rpc-endpoint/) · [ERC-8004 network deployments](https://github.com/erc-8004/erc-8004-contracts#contract-addresses) · [PancakeSwap router integration](https://github.com/pancakeswap/pancakeswap-ai/blob/main/packages/plugins/pancakeswap-driver/skills/swap-integration/SKILL.md)
