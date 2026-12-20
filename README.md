# Pane

Clear signing and on-chain descriptor attestation for Stellar Soroban transactions.

**Live demo:** [pane-delta.vercel.app](https://pane-delta.vercel.app/) | **Demo video:** [Watch on YouTube (1:55)](https://youtu.be/FSbIl_PxZPU) | **Testnet registry:** [`CATC3H…EV3H`](https://stellar.expert/explorer/testnet/contract/CATC3HMRCK7ZBC5QI37DYSLG4EPXKQKKATE2KJUUSZ5KBOCJNSAIEV3H) | **Proof log:** [docs/testnet-proof.md](docs/testnet-proof.md)

---

## Why Pane exists

When users sign a Soroban smart contract transaction on Stellar, wallets often display unreadable base64 XDR and binary `ScVal` arguments. Blind signing makes it hard to spot:

- **Infinite token approvals** (`i128::MAX` spending caps with distant expiry ledgers)
- **Hidden nested authorizations** (Freighter `#2196`-style sub-invocation mismatches)
- **Outdated or revoked labels** that no longer match deployed contract code

Pane turns raw Soroban XDR into a plain-English signing summary before you approve, binds every label's exact UTF-8 SHA-256 hash to the deployed contract's Wasm hash on-chain, and falls back to raw call data whenever a label is revoked or mismatched.

## How it works

```mermaid
flowchart LR
  W["Wallet / dApp<br/>(unsigned XDR)"] --> P["Pane Engine<br/>(read-only)"]
  P --> R["Soroban pane-registry<br/>(Testnet attestation)"]
  P --> O["Reflector Oracle<br/>(USD context)"]
  R --> S["Plain-English summary<br/>+ risk flags"]
  O --> S
  P -. "revoked or mismatch" .-> F["Fail closed:<br/>raw call data"]
```

- **Intent first, raw proof on demand.** Shows what happens in plain words, with full XDR and authorization tree one click away.
- **Fail closed.** Revoked hashes or mismatched bytecode drop straight back to unlabeled raw call data.
- **Read-only by design.** Pane never holds private keys or signs transactions.

## Explore the live app

| Route | What you can try |
| --- | --- |
| [`/`](https://pane-delta.vercel.app/) | Before/after drag slider (`0%–100%`) turning raw base64 XDR into a plain-English card, signing-state switcher with on-chain proof flip card, and SDK snippet. |
| [`/preview`](https://pane-delta.vercel.app/preview) | Four interactive Testnet demos: **Verified contract call**, **Unlimited USDC access** (with Reflector estimate warning), **Hidden extra action** (auth mismatch fallback), and **Revoked label** (simulated live transition). Includes EN/ES/TR translations and custom XDR input. |
| [`/studio`](https://pane-delta.vercel.app/studio) | 3-step Label Builder: pick a contract or paste a `C…` address, edit in **Simple form** or **Raw JSON** with live 3-layer checks (format, schema, SEP-48 interface match), and copy the `stellar contract invoke` publish command. |
| [`/registry`](https://pane-delta.vercel.app/registry) | Browse bundled Contract Display Descriptors, provenance status, SHA-256 fingerprints, and copyable integration snippets. |

## Live Stellar Testnet proofs

All write transactions were executed strictly on **Stellar Testnet** (no Mainnet deployment yet). Full tx hashes and outputs live in [docs/testnet-proof.md](docs/testnet-proof.md).

| Proof | Result |
| --- | --- |
| `pane-registry` contract | Deployed at [`CATC3HMRCK7ZBC5QI37DYSLG4EPXKQKKATE2KJUUSZ5KBOCJNSAIEV3H`](https://stellar.expert/explorer/testnet/contract/CATC3HMRCK7ZBC5QI37DYSLG4EPXKQKKATE2KJUUSZ5KBOCJNSAIEV3H) (`4305 bytes`, Wasm `3a9c01…7ff3d`) |
| Revoked lifecycle (`pane-registry.json`) | Registered at ledger `6348338` -> revoked at ledger `6348352` (`is_hash_revoked: true`) -> replay `register` rejected on-chain with `Error(Contract, #2)` |
| Active attestation (`trustless-work-escrow.json`) | Live Trustless Work Escrow [`CDHAZ2…J6QB`](https://stellar.expert/explorer/testnet/contract/CDHAZ2RTE2MDHYQQ7NATF5IVKIFVGLX6FHJ66OPK6MUXBSTRRXFXJ6QB) (Wasm `38c42f…6474`) attested active at ledger `6348354` |
| Reflector oracle (read-only) | Live SEP-40 `lastprice` checks on both Testnet (`CCYOZJ…RN63`) and Mainnet (`CAFJZQ…4DLN`), capping infinite approvals as `Unlimited (> $10³⁰ · Reflector estimate)` |

## Plug Pane into your app

Call the read-only preview endpoint before opening your wallet signing prompt (`@pane/core` is not published to npm yet):

```js
const res = await fetch("https://pane-delta.vercel.app/api/describe", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    txXdr,
    network: "testnet",
  }),
});

const preview = await res.json();
// Render plain-English intent + risk flags before calling wallet.signTransaction()
```

Optional request fields: `descriptorJson`, `skipCache`, `demoRevoked`.

You can also embed `src/lib/pane-core/` directly in a TypeScript/Next.js project and call `describe(txXdr, options)`.

## Run locally

Requires Node.js 18+ (and Rust/Cargo only if running Soroban contract tests).

```bash
npm ci
npm run dev
```

Open `http://localhost:3000`.

### Checks & tests

```bash
npm run typecheck   # TypeScript check
npm test            # Vitest suite (45 tests)
npm run build       # Next.js production build
cargo test          # Soroban pane-registry contract tests (7 tests)
```

### Environment variables (optional)

Copy `.env.example` to `.env.local` if you want to override public RPC endpoints or oracle IDs:

- `STELLAR_TESTNET_RPC` / `STELLAR_MAINNET_RPC`
- `REFLECTOR_TESTNET_ID` / `REFLECTOR_MAINNET_ID`

## Repository layout

```text
contracts/pane-registry/   Soroban attestation contract (register, get, revoke)
registry/descriptors/      Canonical Contract Display Descriptors (JSON)
src/lib/pane-core/         Pure TypeScript XDR decoder, validator, SAC/Reflector, risk engine
src/app/api/               Read-only Next.js API routes (/describe, /registry, /contract/[id])
src/app/                   App Router pages (/, /preview, /studio, /registry)
src/components/            UI workbench, comparison slider, studio builder, motion primitives
docs/testnet-proof.md      Live Testnet deployment and lifecycle proof
```

## Notes & limitations

- Implements the **Contract Display Descriptors draft** (`SEP: To Be Assigned`).
- `/preview` uses a local simulation for the **Revoked label** toggle so anyone can test the transition without signing a transaction. Real on-chain revocation is documented in [docs/testnet-proof.md](docs/testnet-proof.md).
- No Mainnet `pane-registry` deployment yet.
- The preview API caps outbound Stellar RPC lookups at 8 distinct custom contract IDs per request; unresolved calls stay raw.
