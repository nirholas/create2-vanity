#!/usr/bin/env node
/**
 * Mint a durable issuer key.
 *
 * Prints the private key once, on stdout, and writes it nowhere: put it in your
 * secret manager (or `.env`) as ATTESTATION_KEY and keep it out of the
 * repository. The address is what you publish.
 *
 * Also prints ATTESTATION_PQ_SEED, the 32-byte seed of the ML-DSA-87 key that
 * co-signs every attestation so it stays unforgeable if secp256k1 falls to a
 * quantum computer. Its public key is published in /.well-known/create2-vanity.json.
 *
 *   node server/keygen.mjs
 */

import { secp256k1 } from '@noble/curves/secp256k1.js';
import { bytesToHex } from '@noble/hashes/utils';

import { addressFromPrivateKey, eip55Checksum } from '../src/address.js';
import { PQ_SEED_BYTES, pqSignerFromSeed } from '../src/pq-cosign.js';

const key = secp256k1.utils.randomSecretKey();
const pqSeed = globalThis.crypto.getRandomValues(new Uint8Array(PQ_SEED_BYTES));

console.log('ATTESTATION_KEY=0x%s', bytesToHex(key));
console.log('ATTESTATION_PQ_SEED=0x%s', bytesToHex(pqSeed));
console.log('');
console.log('issuer address: %s', eip55Checksum(addressFromPrivateKey(key)));
console.log('ML-DSA-87 key:  %s', pqSignerFromSeed(pqSeed).kid);
console.log('');
console.log('Store both in a secret manager. Anyone holding it can sign attestations as');
console.log('this service; nobody holding it can touch a ground wallet, because the service');
console.log('never sees one. It is a signing identity, not a wallet: do not fund it.');
