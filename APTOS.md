# LICENSEIT on Aptos Testnet

## Configuration

Use Node 24 or newer. Install dependencies in the root and web directories as described in README.md. The rights registry runs on Aptos Testnet (chain ID 2). The independent Shelby storage integration uses ShelbyNet. The app never changes your wallet network. Mainnet publishing is disabled.

When the package is available, add this single line to the repository root .env and replace the placeholder with the public 64-hex-digit publisher address, including the 0x prefix. Restart the API. You can also set the same variable in PowerShell before starting the application.

```dotenv
LICENSEIT_TESTNET_MODULE=0x<64 hex digits>
```

This must be the account publishing this repository's rights module. A random funded account or an address with just the old receipt_log module will not work. Never paste wallet secrets into this project. The rights API uses public SDK reads. Only the browser wallet signs registration and license transactions.

## Testing and publishing the package

Use Aptos CLI 9.7 or a compatible newer version. Run from the repository root. Use a separate CLI profile for publishing. Keep CLI configuration outside the repository. For local tests the named address is only a compiler input.

```powershell
aptos move test --package-dir move --named-addresses receipt_log=0xcafe
```

If a deployment is needed, first provision a dedicated Testnet publisher profile with the official Aptos CLI in a private directory outside this project. Review the network and address before funding via the [Testnet faucet](https://aptos.dev/network/faucet). Only the authorized publisher should execute the following commands. Publishing is a network write and consumes gas.

```powershell
$package = 'C:\Users\Vishanth K\LICENSEIT\move'
aptos init --network testnet --profile licenseit-testnet
$publisher = Read-Host 'Public address of the Testnet publisher'
aptos move compile --package-dir $package --named-addresses "receipt_log=$publisher"
aptos move publish --package-dir $package --profile licenseit-testnet --named-addresses "receipt_log=$publisher"
```

Check the resulting transaction in [Aptos Explorer](https://explorer.aptoslabs.com/?network=testnet). Inspect the rights module and record entry function. Set LICENSEIT_TESTNET_MODULE and restart with `npm.cmd --prefix web run dev`. Never use a publisher key as an application credential.

## Two-wallet acceptance test

1. Use Petra or another AIP-62 extension with a funded Ed25519 account. Choose Testnet in the wallet. Keyless and multisig authentication are unsupported. Use a browser that loads the extension.
2. Sign in to LICENSEIT. Connect Wallet and select the detected extension. Check the address before linking. Signing the three-minute, single-use challenge permanently binds one address to one local account. The server checks the current Testnet authentication key. New login sessions require fresh verification.
3. Register an image, inspect the wallet transaction and confirm the module, signer and artwork digest. Reject once to test recovery. Open Studio → Transactions and retry. A staged upload stays outside the gallery until the matching successful event is retrieved. If Shelby is enabled, the preview may already have been stored there even after rejection.
4. For a legacy work, use Register on Testnet in its Passport and sign the existing versions in order. Local receipts remain local. For a new work, publish terms in License Studio. Check the v1 digest and explorer link.
5. Use a second browser profile, LICENSEIT account and funded Testnet wallet. Acquire a free license. Then test a request requiring approval and sign the decision from the creator profile. Reject a separate request. Check the wallet receipt, timestamps, permissions, licensee address and explorer links.
6. Publish v2 and verify the old receipt still references v1. Check the original file in Verify. Paste an artwork ID, Passport URL, issued receipt ID or indexed transaction hash from another signed-out browser. Compare each event with Explorer. Change the connected wallet or choose a different network and confirm signing is blocked.
7. If the connection drops, inspect the wallet history first. In Transactions use the existing submission hash to recover the operation. Never sign a second time when the first transaction may still be pending.

## Data and trust boundaries

Move stores creator-scoped tables, immutable version commitments, approval status and exclusivity intervals. The Recorded event includes signer-related addresses, artwork ID, version, reference, scope digest, license policy and chain timestamp. The reference is a metadata commitment for registration, artwork ID for publication, and receipt UUID for requests and decisions. Terms use SHA-256 over UTF-8 JSON serialized in the validated schema order in web/src/rights.ts. Keep that field order and permission order stable. Updated descriptive metadata does not change the registration snapshot. No email, original file, private request note or raw contract text goes on Aptos.

The SQLite journal links local records to transactions. Verification reads those transactions from Testnet again. It is not a network-wide indexer. An unknown hash, unavailable node or unconfigured contract is not evidence of a verified license. Keep the database and backups private. Use a separate database per deployment. Submitted operations can be reconciled from the Transactions screen. A failed wallet submission never creates a confirmed local receipt.

The API integration test uses temporary Ed25519 accounts and stubbed network responses in an in-memory database. Move tests run in the local Move VM. Neither constitutes live Testnet evidence.
