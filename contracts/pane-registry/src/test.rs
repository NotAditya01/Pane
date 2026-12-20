#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, AuthorizedFunction, AuthorizedInvocation, Ledger},
    Address, BytesN, Env, IntoVal, String, Symbol,
};

fn setup() -> (Env, PaneRegistryClient<'static>) {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = env.register(PaneRegistry, ());
    let client = PaneRegistryClient::new(&env, &contract_id);
    (env, client)
}

fn bytes32(env: &Env, byte: u8) -> BytesN<32> {
    BytesN::from_array(env, &[byte; 32])
}

#[test]
fn register_and_get_returns_active_attestation() {
    let (env, client) = setup();
    env.ledger().set_sequence_number(100);

    let curator = Address::generate(&env);
    let wasm_hash = bytes32(&env, 0x11);
    let desc_hash = bytes32(&env, 0x22);
    let uri = String::from_str(&env, "https://pane.dev/descriptors/aquarius.json");

    assert_eq!(client.get(&wasm_hash, &curator), None);
    assert!(!client.is_hash_revoked(&curator, &desc_hash));

    client.register(&curator, &wasm_hash, &desc_hash, &uri);

    let att = client.get(&wasm_hash, &curator).expect("attestation exists");
    assert_eq!(
        att,
        Attestation {
            descriptor_sha256: desc_hash.clone(),
            uri,
            ledger: 100,
            revoked: false,
        }
    );
    assert!(!client.is_hash_revoked(&curator, &desc_hash));
}

#[test]
fn uri_bounds_enforced() {
    let (env, client) = setup();
    let curator = Address::generate(&env);
    let wasm_hash = bytes32(&env, 0x11);
    let desc_hash = bytes32(&env, 0x22);

    let empty = String::from_str(&env, "");
    let res_empty = client.try_register(&curator, &wasm_hash, &desc_hash, &empty);
    assert_eq!(res_empty, Err(Ok(RegistryError::InvalidUri)));

    let too_long_bytes = [b'a'; 257];
    let too_long = String::from_bytes(&env, &too_long_bytes);
    let res_too_long = client.try_register(&curator, &wasm_hash, &desc_hash, &too_long);
    assert_eq!(res_too_long, Err(Ok(RegistryError::InvalidUri)));

    let max_valid_bytes = [b'b'; 256];
    let max_valid = String::from_bytes(&env, &max_valid_bytes);
    client.register(&curator, &wasm_hash, &desc_hash, &max_valid);

    let att = client.get(&wasm_hash, &curator).expect("attestation exists");
    assert_eq!(att.uri, max_valid);
}

#[test]
fn revoke_marks_revoked_updates_ledger_and_preserves_audit_trail() {
    let (env, client) = setup();
    env.ledger().set_sequence_number(50);

    let curator = Address::generate(&env);
    let wasm_hash = bytes32(&env, 0x33);
    let desc_hash = bytes32(&env, 0x44);
    let uri = String::from_str(&env, "https://pane.dev/descriptors/escrow.json");

    client.register(&curator, &wasm_hash, &desc_hash, &uri);

    env.ledger().set_sequence_number(75);
    client.revoke(&curator, &wasm_hash);

    let att = client.get(&wasm_hash, &curator).expect("attestation preserved");
    assert_eq!(
        att,
        Attestation {
            descriptor_sha256: desc_hash.clone(),
            uri,
            ledger: 75,
            revoked: true,
        }
    );
    assert!(client.is_hash_revoked(&curator, &desc_hash));
}

#[test]
fn revoked_hash_cannot_be_replayed_even_after_replacement() {
    let (env, client) = setup();
    let curator = Address::generate(&env);
    let wasm_hash = bytes32(&env, 0x55);
    let revoked_hash = bytes32(&env, 0x66);
    let replacement_hash = bytes32(&env, 0x77);
    let uri_v1 = String::from_str(&env, "https://pane.dev/descriptors/v1.json");
    let uri_v2 = String::from_str(&env, "https://pane.dev/descriptors/v2.json");

    client.register(&curator, &wasm_hash, &revoked_hash, &uri_v1);
    client.revoke(&curator, &wasm_hash);

    let direct_replay = client.try_register(&curator, &wasm_hash, &revoked_hash, &uri_v1);
    assert_eq!(direct_replay, Err(Ok(RegistryError::AlreadyRevokedHash)));

    client.register(&curator, &wasm_hash, &replacement_hash, &uri_v2);
    let replaced = client.get(&wasm_hash, &curator).expect("replacement exists");
    assert_eq!(replaced.descriptor_sha256, replacement_hash);
    assert!(!replaced.revoked);

    let post_replacement_replay =
        client.try_register(&curator, &wasm_hash, &revoked_hash, &uri_v1);
    assert_eq!(
        post_replacement_replay,
        Err(Ok(RegistryError::AlreadyRevokedHash))
    );
    assert!(client.is_hash_revoked(&curator, &revoked_hash));
}

#[test]
fn cross_curator_isolation() {
    let (env, client) = setup();
    let curator_a = Address::generate(&env);
    let curator_b = Address::generate(&env);
    let wasm_hash = bytes32(&env, 0x88);
    let shared_desc_hash = bytes32(&env, 0x99);
    let uri_a = String::from_str(&env, "https://curator-a.example/desc.json");
    let uri_b = String::from_str(&env, "https://curator-b.example/desc.json");

    client.register(&curator_a, &wasm_hash, &shared_desc_hash, &uri_a);
    client.revoke(&curator_a, &wasm_hash);

    client.register(&curator_b, &wasm_hash, &shared_desc_hash, &uri_b);

    let att_a = client.get(&wasm_hash, &curator_a).expect("curator A preserved");
    assert!(att_a.revoked);
    assert_eq!(att_a.uri, uri_a);
    assert!(client.is_hash_revoked(&curator_a, &shared_desc_hash));

    let att_b = client.get(&wasm_hash, &curator_b).expect("curator B active");
    assert!(!att_b.revoked);
    assert_eq!(att_b.uri, uri_b);
    assert_eq!(att_b.descriptor_sha256, shared_desc_hash);
    assert!(!client.is_hash_revoked(&curator_b, &shared_desc_hash));
}

#[test]
fn revoke_missing_or_already_revoked_errors() {
    let (env, client) = setup();
    let curator = Address::generate(&env);
    let wasm_hash = bytes32(&env, 0xaa);
    let desc_hash = bytes32(&env, 0xbb);
    let uri = String::from_str(&env, "https://pane.dev/descriptors/test.json");

    let missing = client.try_revoke(&curator, &wasm_hash);
    assert_eq!(missing, Err(Ok(RegistryError::NotFound)));

    client.register(&curator, &wasm_hash, &desc_hash, &uri);
    client.revoke(&curator, &wasm_hash);

    let second_revoke = client.try_revoke(&curator, &wasm_hash);
    assert_eq!(second_revoke, Err(Ok(RegistryError::AlreadyRevoked)));
}

#[test]
fn register_and_revoke_require_curator_auth() {
    let (env, client) = setup();
    let curator = Address::generate(&env);
    let wasm_hash = bytes32(&env, 0xcc);
    let desc_hash = bytes32(&env, 0xdd);
    let uri = String::from_str(&env, "https://pane.dev/descriptors/auth-check.json");

    client.register(&curator, &wasm_hash, &desc_hash, &uri);
    assert_eq!(
        env.auths(),
        std::vec![(
            curator.clone(),
            AuthorizedInvocation {
                function: AuthorizedFunction::Contract((
                    client.address.clone(),
                    Symbol::new(&env, "register"),
                    (
                        curator.clone(),
                        wasm_hash.clone(),
                        desc_hash.clone(),
                        uri.clone()
                    )
                        .into_val(&env),
                )),
                sub_invocations: std::vec![],
            },
        )]
    );

    client.revoke(&curator, &wasm_hash);
    assert_eq!(
        env.auths(),
        std::vec![(
            curator.clone(),
            AuthorizedInvocation {
                function: AuthorizedFunction::Contract((
                    client.address.clone(),
                    Symbol::new(&env, "revoke"),
                    (curator.clone(), wasm_hash.clone()).into_val(&env),
                )),
                sub_invocations: std::vec![],
            },
        )]
    );
}
