# Pane

Developer security workbench, registry, and on-chain attestation layer for Stellar Contract Display Descriptors.

## Local workbench

Run `npm ci` and `npm run dev`. Open `http://localhost:3000`. Use `npm run typecheck`, `npm test` and `npm run build` to check the project.

- Preview displays Soroban contract invocations and their authorization entries only. Other operations require separate review. The four unsigned Testnet fixtures use deterministic local addresses. Only exact fixture XDR activates simulated trust. The registry has no live deployment configured.
- Studio checks exact UTF-8 bytes. The local M1 spec in `src/lib/m1-spec.json` contains the individual base64 XDR entries from `contract.Spec.fromWasm(bytes).entries` for the release hash in `registry/descriptors/pane-registry.json`. Other specs require a successful RPC lookup. The CLI templates use POSIX shell quoting.
- Registry reads Git files server-side. A draft reference or placeholder does not establish an on-chain binding.
- The preview API sends up to eight distinct custom contract IDs per request to Stellar RPC. Unresolved calls stay raw. Configure `STELLAR_TESTNET_RPC` or `STELLAR_MAINNET_RPC` to override the public endpoints. Optional `REFLECTOR_TESTNET_ID` and `REFLECTOR_MAINNET_ID` enable read-only price simulations against a compatible USD oracle with 14 price decimals. Missing or stale prices are omitted.
