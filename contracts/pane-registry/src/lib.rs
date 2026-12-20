#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, Address, BytesN, Env,
    String,
};

const MAX_URI_LEN: u32 = 256;
const PERSISTENT_LIFETIME_THRESHOLD: u32 = 120_960;
const PERSISTENT_BUMP_AMOUNT: u32 = 518_400;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Attestation {
    pub descriptor_sha256: BytesN<32>,
    pub uri: String,
    pub ledger: u32,
    pub revoked: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Attestation(BytesN<32>, Address),
    RevokedHash(Address, BytesN<32>),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum RegistryError {
    InvalidUri = 1,
    AlreadyRevokedHash = 2,
    NotFound = 3,
    AlreadyRevoked = 4,
}

#[contractevent(topics = ["register"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RegisterEvent {
    #[topic]
    pub wasm_hash: BytesN<32>,
    #[topic]
    pub curator: Address,
    pub descriptor_sha256: BytesN<32>,
    pub uri: String,
    pub ledger: u32,
}

#[contractevent(topics = ["revoke"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RevokeEvent {
    #[topic]
    pub wasm_hash: BytesN<32>,
    #[topic]
    pub curator: Address,
    pub descriptor_sha256: BytesN<32>,
    pub ledger: u32,
}

#[contract]
pub struct PaneRegistry;

#[contractimpl]
impl PaneRegistry {
    pub fn register(
        env: Env,
        curator: Address,
        wasm_hash: BytesN<32>,
        descriptor_sha256: BytesN<32>,
        uri: String,
    ) -> Result<(), RegistryError> {
        curator.require_auth();

        let uri_len = uri.len();
        if uri_len == 0 || uri_len > MAX_URI_LEN {
            return Err(RegistryError::InvalidUri);
        }

        let revoked_key = DataKey::RevokedHash(curator.clone(), descriptor_sha256.clone());
        if env
            .storage()
            .persistent()
            .get::<_, bool>(&revoked_key)
            .unwrap_or(false)
        {
            return Err(RegistryError::AlreadyRevokedHash);
        }

        let ledger = env.ledger().sequence();
        let attestation = Attestation {
            descriptor_sha256: descriptor_sha256.clone(),
            uri: uri.clone(),
            ledger,
            revoked: false,
        };

        let key = DataKey::Attestation(wasm_hash.clone(), curator.clone());
        let storage = env.storage().persistent();
        storage.set(&key, &attestation);
        storage.extend_ttl(&key, PERSISTENT_LIFETIME_THRESHOLD, PERSISTENT_BUMP_AMOUNT);

        RegisterEvent {
            wasm_hash,
            curator,
            descriptor_sha256,
            uri,
            ledger,
        }
        .publish(&env);

        Ok(())
    }

    pub fn revoke(
        env: Env,
        curator: Address,
        wasm_hash: BytesN<32>,
    ) -> Result<(), RegistryError> {
        curator.require_auth();

        let key = DataKey::Attestation(wasm_hash.clone(), curator.clone());
        let storage = env.storage().persistent();
        let mut attestation: Attestation = storage.get(&key).ok_or(RegistryError::NotFound)?;

        if attestation.revoked {
            return Err(RegistryError::AlreadyRevoked);
        }

        let ledger = env.ledger().sequence();
        attestation.revoked = true;
        attestation.ledger = ledger;
        storage.set(&key, &attestation);

        let revoked_key =
            DataKey::RevokedHash(curator.clone(), attestation.descriptor_sha256.clone());
        storage.set(&revoked_key, &true);

        storage.extend_ttl(&key, PERSISTENT_LIFETIME_THRESHOLD, PERSISTENT_BUMP_AMOUNT);
        storage.extend_ttl(
            &revoked_key,
            PERSISTENT_LIFETIME_THRESHOLD,
            PERSISTENT_BUMP_AMOUNT,
        );

        RevokeEvent {
            wasm_hash,
            curator,
            descriptor_sha256: attestation.descriptor_sha256,
            ledger,
        }
        .publish(&env);

        Ok(())
    }

    pub fn get(env: Env, wasm_hash: BytesN<32>, curator: Address) -> Option<Attestation> {
        let key = DataKey::Attestation(wasm_hash, curator);
        env.storage().persistent().get(&key)
    }

    pub fn is_hash_revoked(env: Env, curator: Address, descriptor_sha256: BytesN<32>) -> bool {
        let key = DataKey::RevokedHash(curator, descriptor_sha256);
        env.storage().persistent().get(&key).unwrap_or(false)
    }
}

#[cfg(test)]
mod test;
