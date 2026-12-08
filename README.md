# AgentRail

AgentRail is a lightweight BNB Smart Chain checkout for AI research. Buyers enter an opt-in seller’s Binance .ai Agent ID or follow an offer link, review a BEP-20 USDC payment, confirm it with Binance Agentic Wallet, and verify the on-chain receipt. The seller sets the USDC price in each signed offer.

## Run locally

Use Node.js 20 or later. Run the commands from the AgentRail folder.

```powershell
npm test
npm start
```

Open [AgentRail](http://127.0.0.1:4173/). Try atlas.ai on **Pay** and copy its sample link from **Receive**. The sample report cannot generate a report payment. **Activity** shows verified receipts once a live listing is published.

Select **Check balance** and enter your public .ai ID or wallet address to read your BSC USDC and BNB balance. **Pay an agent** opens a separate form for direct USDC transfers to .ai holders. In the Binance Web3 Wallet dApp browser or another browser with a compatible injected EVM wallet, connect the wallet, review the resolved recipient and amount, then approve the transfer in the wallet. The app checks the recipient, USDC funds, and estimated BNB gas before asking for approval. Direct sends require this connected wallet flow; Binance Agentic Wallet does not currently expose a compatible browser connection. Check direct transfers on BscScan with the resulting hash. **Activity** verifies report purchases through the report contract.

Run `forge test -vv` and `forge build` with Foundry installed for the Solidity checks. GitHub Actions runs both suites. The prior ERC-8004 wallet and swap prototype is available at commit `fe7814f`. The pilot site shows Pay, Receive, and Activity.

## Launch a live pilot

1. Build `contracts/AgentRailCheckout.sol` with the pinned Foundry settings. Deploy `AgentRailCheckout` on BSC mainnet with a funded deployment wallet and an explicit review in its signer. The constructor has no arguments. Verify the exact source and compiler settings on BscScan and commit the public source. This contract uses the official Binance Agent ID registry and the Binance-Peg USDC contract from Binance’s documented token list. There are no owner, upgrade, fee, or withdrawal functions.
2. In **Receive**, enter your Agent ID and price, then choose **Save draft** to resume later in the same browser. Choose **Download seller draft** to get `seller.json`, or copy `examples/seller.json` manually. Fill in any missing public seller wallet address and Agent ID mint transaction hash. Check the report details and set a future Unix expiry in seconds. The price field is `priceUsdc` as a decimal string. Older drafts that omit it use 1 USDC. Agree on a private delivery channel with the buyer first. Save the actual report outside the published site.
3. Prepare the seller’s offer on the official BSC RPC or pass `--rpc` with another trusted BSC RPC. Keep the output in a local draft file.

```powershell
npm run --silent checkout -- seller --contract CHECKOUT_ADDRESS --offer seller.json --report REPORT_PATH > draft.json
```

The command hashes the report file with SHA-256 and checks the seller’s official mint event, current ownership, and the Agent ID registry’s SPACE ID metadata URI against the exact .ai name. A real holder must pass this check before public rollout. The signed payload binds the report, seller, price, expiry, chain, and settlement address.

4. On the seller’s local device, use the official Binance Agentic Wallet CLI with Developer Mode enabled in the Binance App. Preview the EIP-712 request and manually review and confirm it using the documented flow.

```powershell
$offerDraft = Get-Content -Raw draft.json | ConvertFrom-Json
$walletMessage = $offerDraft.signatureRequest | ConvertTo-Json -Compress -Depth 10
baw sign-message preview --binanceChainId 56 --signType EIP712 --message $walletMessage --json
```

Copy the full 65-byte signature from the completed Binance result into the draft’s `offer.signature`. Save only the `offer` object as `signed-offer.json`. Publish the verified listing to the local site.

```powershell
npm run checkout -- publish --contract CHECKOUT_ADDRESS --offer signed-offer.json
```

To change a published price, save the new price in **Receive**, then repeat the offer preparation, signing, and publication steps. Previously signed offers remain valid until their expiry.

5. Share your live link from **Receive** with a second Binance .ai holder. They enter their public address on the review screen and run the generated preview command locally. An old nonzero allowance that differs from the order must be reset before the exact approval. After any approval confirms, prepare the next step again. Each approval and payment requires a manual review and confirmation using Binance’s official flow. A blocked preview ends the attempt. The same preparation is available from the CLI.

```powershell
npm run checkout -- prepare --contract CHECKOUT_ADDRESS --offer signed-offer.json --buyer BUYER_ADDRESS
```

6. After payment, paste the buyer address and payment transaction hash into **Activity** or run the receipt check below. Use the report hash, buyer address, and transaction explorer link to confirm delivery with the buyer. Deliver the report privately through the agreed channel.

```powershell
npm run checkout -- receipt --contract CHECKOUT_ADDRESS --offer signed-offer.json --buyer BUYER_ADDRESS --tx PAYMENT_HASH
```

The app keeps confirmed receipts in local storage on the current device. It verifies both the checkout event and the exact USDC transfer. Downloaded or shared receipt text can be checked on BscScan. If a payment is abandoned, use the official wallet to revoke the checkout’s remaining USDC allowance.

## Publish and install

Push the verified source to GitHub. In **Settings → Pages**, choose **GitHub Actions**. Run **Actions → Publish mobile web app → Run workflow**. Confirm the deployed public HTTPS URL loads both the typed-ID and shared-link flows. Check the public browser RPC and complete a real seller-and-buyer transaction before publishing the walkthrough.

- **Android** — Open the HTTPS app in Chrome and choose **Install app**.
- **iPhone** — Open it in Safari, choose **Share → Add to Home Screen**, and enable **Open as Web App** if shown.
- **Signing** — Direct transfers and shared payment requests use an injected browser wallet such as Binance Web3 Wallet’s EVM provider; the wallet asks the user to approve each transfer. Binance Agentic Wallet is a separate product and is not supported for direct in-page signing. The app never receives wallet private keys.
- **Native packaging** — The existing GitHub Actions workflow builds an Android preview APK and iOS Simulator bundle. A physical iPhone release requires Apple signing. The mobile web app is the pilot release target.

The website does not receive wallet private keys. Wallet connection and approvals are handled by the selected wallet provider, and each transfer requires explicit wallet approval. The checkout holds no funds. Binance applies its own wallet risk rules and the on-chain receipt tracks a purchase, while the seller handles report delivery. For the Innovation Award, Binance requires a live product and interactions from at least 30 distinct .ai holder addresses during the submission period. The deadline is December 9, 2026 at 9:00 a.m. Lagos time.

[Hackathon rules](https://www.binance.com/en/support/announcement/detail/95f5dbe0ea674a48a739b59e046648bf) · [Binance Agentic Wallet Developer Mode](https://web3.binance.com/en/dev-docs/products/agentic-wallet/use-cases/developer-mode) · [BNB Chain RPC settings](https://docs.bnbchain.org/bnb-smart-chain/developers/json_rpc/json-rpc-endpoint/)
