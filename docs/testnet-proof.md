# Pane — Stellar Testnet Deployment & On-Chain Lifecycle Proof

All write operations below were executed exclusively on **Stellar Testnet** using a dedicated Friendbot-funded Testnet identity (`pane-testnet`). No Mainnet writes were performed and no secret keys are stored or logged anywhere in this repository.

## 1. Deployed `pane-registry` Contract (Testnet)

| Field | Value |
| --- | --- |
| **Network** | Stellar Testnet (`Test SDF Network ; September 2015`) |
| **Contract ID** | `CATC3HMRCK7ZBC5QI37DYSLG4EPXKQKKATE2KJUUSZ5KBOCJNSAIEV3H` |
| **Public Curator (`pane-testnet`)** | `GAMVHCVOOI52NWRB5XZVEP25IDVZ6WZEAD4LEGUOS4C5B4EBVSCXJE74` |
| **Wasm Hash (SHA-256)** | `3a9c0106f473d3e28e9d64a18ab73141fcc3862d673b75ee7067ef8696d7ff3d` |
| **Wasm Size** | `4305 bytes` (`target/wasm32v1-none/release/pane_registry.wasm`) |
| **Install Tx Hash** | `431336d3be1d0680c4c2ad3f84d8d30115af6c547d28ebd874062deccde42a38` |
| **Deploy Tx Hash** | `f16cbcaadf2c8f44c8461eeb9918f00b1458c3d6ff95c135baba1689b5783b40` |

- **Contract Explorer:** https://stellar.expert/explorer/testnet/contract/CATC3HMRCK7ZBC5QI37DYSLG4EPXKQKKATE2KJUUSZ5KBOCJNSAIEV3H
- **Install Tx:** https://stellar.expert/explorer/testnet/tx/431336d3be1d0680c4c2ad3f84d8d30115af6c547d28ebd874062deccde42a38
- **Deploy Tx:** https://stellar.expert/explorer/testnet/tx/f16cbcaadf2c8f44c8461eeb9918f00b1458c3d6ff95c135baba1689b5783b40

## 2. Live On-Chain Lifecycle Proof (`register` -> `get` -> `revoke` -> replay rejection)

### A. Revoked Lifecycle (`registry/descriptors/pane-registry.json`)

- **Target Wasm Hash:** `3a9c0106f473d3e28e9d64a18ab73141fcc3862d673b75ee7067ef8696d7ff3d`
- **Descriptor SHA-256 (exact UTF-8):** `59f54a9267fb400d72faee84002e6f20cde31f3ccc9f36ce706725cb50a3c0e5`
- **URI:** `https://raw.githubusercontent.com/NotAditya01/pane/main/registry/descriptors/pane-registry.json`

1. **`register` (active attestation created):**
   - **Tx Hash:** `1ff4f9940bcc0250db2f4000617fd29377b0ccd5238b80f3c9b18f7c719e5ef2`
   - **Ledger:** `6348338`
   - **Explorer:** https://stellar.expert/explorer/testnet/tx/1ff4f9940bcc0250db2f4000617fd29377b0ccd5238b80f3c9b18f7c719e5ef2
2. **`get` (read-only simulation confirmed active):**
   ```json
   {"descriptor_sha256":"59f54a9267fb400d72faee84002e6f20cde31f3ccc9f36ce706725cb50a3c0e5","ledger":6348338,"revoked":false,"uri":"https://raw.githubusercontent.com/NotAditya01/pane/main/registry/descriptors/pane-registry.json"}
   ```
3. **`revoke` (revoked & permanently blocklisted):**
   - **Tx Hash:** `996849068bb999c8c4b133e33deb08b558c4621de0e64d1628e52f32044ea999`
   - **Ledger:** `6348352`
   - **Explorer:** https://stellar.expert/explorer/testnet/tx/996849068bb999c8c4b133e33deb08b558c4621de0e64d1628e52f32044ea999
   - **`get` output:**
     ```json
     {"descriptor_sha256":"59f54a9267fb400d72faee84002e6f20cde31f3ccc9f36ce706725cb50a3c0e5","ledger":6348352,"revoked":true,"uri":"https://raw.githubusercontent.com/NotAditya01/pane/main/registry/descriptors/pane-registry.json"}
     ```
   - **`is_hash_revoked` output:** `true`
4. **Replay `register` with same revoked hash (rejected on-chain):**
   - **Exact Error:** `error: transaction simulation failed: HostError: Error(Contract, #2)` (`RegistryError::AlreadyRevokedHash`)

### B. Active Trusted Attestation (`registry/descriptors/trustless-work-escrow.json`)

- **Verified Testnet Escrow Contract:** `CDHAZ2RTE2MDHYQQ7NATF5IVKIFVGLX6FHJ66OPK6MUXBSTRRXFXJ6QB`
- **Target Wasm Hash:** `38c42f5476192aabe5ae14aa773231a6e08c013ce4683aa387f2dc9e69376474`
- **Descriptor SHA-256 (exact UTF-8):** `66c3ac622a2e39ec452fb5205a60ba66e67de678c512f6afffa23fdc986eee44`
- **URI:** `https://raw.githubusercontent.com/NotAditya01/pane/main/registry/descriptors/trustless-work-escrow.json`

1. **`register` (active attestation kept live for `/api/describe` `TRUSTED_ATTESTATION` reads):**
   - **Tx Hash:** `e885d4fd212c8fe06a99b0a95c23605639984bf3d00de40d52f9f7b22f71ae2b`
   - **Ledger:** `6348354`
   - **Explorer:** https://stellar.expert/explorer/testnet/tx/e885d4fd212c8fe06a99b0a95c23605639984bf3d00de40d52f9f7b22f71ae2b
2. **`get` output:**
   ```json
   {"descriptor_sha256":"66c3ac622a2e39ec452fb5205a60ba66e67de678c512f6afffa23fdc986eee44","ledger":6348354,"revoked":false,"uri":"https://raw.githubusercontent.com/NotAditya01/pane/main/registry/descriptors/trustless-work-escrow.json"}
   ```

## 3. Ecosystem Tool Read-Only Verification

### Reflector Network SEP-40 Price Oracle (External CEX & DEX Feed)
- **Testnet Oracle ID:** `CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63`
  - Verified live read-only `lastprice(Asset::Other(Symbol("XLM")))`: `{"price":"11741574902335","timestamp":1797765000}` (14 decimals)
- **Mainnet Oracle ID:** `CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN`
  - Verified live read-only `lastprice(Asset::Other(Symbol("XLM")))`: `{"price":"11743704339918","timestamp":1797765000}`
  - Verified live read-only `lastprice(Asset::Other(Symbol("BTC")))`: `{"price":"4635660445622466774","timestamp":1797765000}`

### Trustless Work Escrow (Testnet Read-Only Verification)
- **Verified Testnet Contract:** `CDHAZ2RTE2MDHYQQ7NATF5IVKIFVGLX6FHJ66OPK6MUXBSTRRXFXJ6QB`
- **Live RPC `ContractCodeEntry` Wasm Hash:** `38c42f5476192aabe5ae14aa773231a6e08c013ce4683aa387f2dc9e69376474`
- **SEP-48 Functions Verified:** `fund_escrow`, `release_funds`, `approve_milestone`, `dispute_escrow`, `resolve_dispute`, `initialize_escrow`, `tw_new_single_release_escrow`, etc.
- Updated `registry/descriptors/trustless-work-escrow.json` with the real verified Wasm hash and SEP-48-aligned field paths.
