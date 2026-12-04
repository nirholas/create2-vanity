/**
 * Post-quantum co-signatures for vanity attestations (`three.ws/pq-cosign/v1`).
 *
 * An attestation is signed with secp256k1 so a contract can check it with
 * `ecrecover`. That signature is classical: whoever can solve the elliptic-curve
 * discrete log (a large quantum computer, or a classical advance) can forge an
 * attestation for any issuer address. A co-signature with ML-DSA-87 (FIPS 204,
 * the CNSA 2.0 signature) keeps the document unforgeable off chain as long as
 * either scheme holds, and it sits outside the EIP-712 struct, so the on-chain
 * check is unchanged.
 *
 * Construction, byte-compatible with the three.ws platform verifiers:
 *
 *   message' = UTF-8("three.ws/pq-cosign/v1\n" + purpose + "\n" + issuer + "\n") || message
 *   pq       = { v: 1, alg: "ML-DSA-87", kid, sig: base64url(ML-DSA-87.sign(message', sk)) }
 *
 *   - `message` is the 32-byte EIP-712 digest, the exact bytes the secp256k1
 *     signature covers, so both signatures attest to one statement.
 *   - `purpose` names the document type, so a co-signature cannot be replayed
 *     onto another kind of document.
 *   - `issuer` is the EIP-55 issuer address the document names, so a
 *     co-signature cannot be lifted onto a document that claims another signer.
 *   - `kid` is "mldsa87:" + 32 hex chars of sha256(publicKey). The 2,592-byte
 *     public key is not carried in the document; verifiers resolve the kid
 *     against the key list the issuer publishes. An unknown kid always fails.
 *
 * Policy (`evaluatePqCosign`): present and valid under a published key passes;
 * present but invalid, malformed or under an unknown key always fails; absent
 * fails only when the verifier requires a co-signature, which is the defence
 * against a downgrade (a forger of secp256k1 simply leaves the field out).
 *
 * Pure @noble, so it runs the same in Node, Cloudflare Workers and the browser.
 */

import { ml_dsa87 } from '@noble/post-quantum/ml-dsa.js';
import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex } from '@noble/hashes/utils';

export const PQ_COSIGN_VERSION = 'three.ws/pq-cosign/v1';
export const PQ_COSIGN_ALG = 'ML-DSA-87';
export const PQ_PUBLIC_KEY_BYTES = 2592;
export const PQ_SIGNATURE_BYTES = 4627;
export const PQ_SEED_BYTES = 32;

/** The purpose string for this project's attestations. */
export const ATTESTATION_PQ_PURPOSE = 'create2-vanity-attestation';

/** Every document type that may carry a co-signature. Unknown purposes are refused. */
export const PQ_PURPOSES = Object.freeze([ATTESTATION_PQ_PURPOSE]);

const enc = new TextEncoder();

export function toBase64url(bytes) {
	let bin = '';
	for (let i = 0; i < bytes.length; i += 0x8000) {
		bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
	}
	return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64url(str) {
	if (typeof str !== 'string' || !/^[A-Za-z0-9_-]*$/.test(str)) throw new Error('not base64url');
	const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
	const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/') + pad);
	const out = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
	return out;
}

/** Key id for an ML-DSA-87 public key: "mldsa87:" + 32 hex chars of its sha256. */
export function pqKeyId(publicKey) {
	if (!(publicKey instanceof Uint8Array) || publicKey.length !== PQ_PUBLIC_KEY_BYTES) {
		throw new Error(`an ML-DSA-87 public key is ${PQ_PUBLIC_KEY_BYTES} bytes`);
	}
	return `mldsa87:${bytesToHex(sha256(publicKey)).slice(0, 32)}`;
}

/** The exact bytes ML-DSA-87 signs for a co-signature. */
export function pqCosignMessage({ purpose, issuer, message }) {
	if (!PQ_PURPOSES.includes(purpose)) throw new Error(`unknown co-signature purpose "${purpose}"`);
	if (typeof issuer !== 'string' || !issuer || /[\n\r]/.test(issuer)) {
		throw new Error('issuer must be a non-empty single-line string');
	}
	if (!(message instanceof Uint8Array)) throw new TypeError('message must be a Uint8Array');
	const head = enc.encode(`${PQ_COSIGN_VERSION}\n${purpose}\n${issuer}\n`);
	const out = new Uint8Array(head.length + message.length);
	out.set(head, 0);
	out.set(message, head.length);
	return out;
}

/**
 * A co-signer for a 32-byte FIPS 204 seed. Key generation is deterministic, so
 * the seed is the only secret an operator stores.
 * @param {Uint8Array} seed
 */
export function pqSignerFromSeed(seed) {
	if (!(seed instanceof Uint8Array) || seed.length !== PQ_SEED_BYTES) {
		throw new Error(`an ML-DSA-87 seed is exactly ${PQ_SEED_BYTES} bytes`);
	}
	const { publicKey, secretKey } = ml_dsa87.keygen(seed);
	const kid = pqKeyId(publicKey);
	return {
		alg: PQ_COSIGN_ALG,
		kid,
		publicKey,
		/** The entry to publish in the issuer's key list. */
		published() {
			return { alg: PQ_COSIGN_ALG, kid, publicKey: toBase64url(publicKey), status: 'active' };
		},
		/** Co-sign the exact bytes the secp256k1 signature covers. */
		cosign({ purpose, issuer, message }) {
			const sig = ml_dsa87.sign(pqCosignMessage({ purpose, issuer, message }), secretKey);
			return { v: 1, alg: PQ_COSIGN_ALG, kid, sig: toBase64url(sig) };
		},
	};
}

/**
 * Normalize a published key list into `[{ kid, publicKey }]`. Entries whose kid
 * does not match their key are dropped, so a tampered list cannot alias keys.
 */
export function normalizePqKeys(input) {
	const list = Array.isArray(input) ? input : Array.isArray(input?.keys) ? input.keys : [];
	const out = [];
	for (const entry of list) {
		if (!entry || entry.alg !== PQ_COSIGN_ALG) continue;
		try {
			const pk = typeof entry.publicKey === 'string' ? fromBase64url(entry.publicKey) : entry.publicKey;
			if (!(pk instanceof Uint8Array) || pk.length !== PQ_PUBLIC_KEY_BYTES) continue;
			const kid = pqKeyId(pk);
			if (entry.kid && entry.kid !== kid) continue;
			if (entry.status && entry.status !== 'active' && entry.status !== 'retired') continue;
			out.push({ kid, publicKey: pk });
		} catch {
			continue;
		}
	}
	return out;
}

/**
 * Apply the verification policy to a document's (possibly absent) co-signature.
 * Never throws.
 *
 * @param {object|undefined|null} pq the document's `pq` field
 * @param {{ purpose: string, issuer: string, message: Uint8Array }} statement
 * @param {{ keys?: unknown, require?: boolean }} [policy]
 * @returns {{ ok: boolean, present: boolean, verified: boolean, reason: string, kid: string|null }}
 */
export function evaluatePqCosign(pq, statement, { keys = [], require = false } = {}) {
	if (pq === undefined || pq === null) {
		return require
			? { ok: false, present: false, verified: false, reason: 'pq_required', kid: null }
			: { ok: true, present: false, verified: false, reason: 'pq_absent', kid: null };
	}
	const kid = typeof pq?.kid === 'string' ? pq.kid : null;
	const fail = (reason) => ({ ok: false, present: true, verified: false, reason, kid });
	if (typeof pq !== 'object' || pq.v !== 1 || pq.alg !== PQ_COSIGN_ALG) return fail('pq_unsupported');
	const key = normalizePqKeys(keys).find((k) => k.kid === kid);
	if (!key) return fail('pq_key_unknown');
	let sig;
	let msg;
	try {
		sig = fromBase64url(pq.sig);
		if (sig.length !== PQ_SIGNATURE_BYTES) return fail('pq_malformed');
		msg = pqCosignMessage(statement);
	} catch {
		return fail('pq_malformed');
	}
	let ok = false;
	try {
		ok = ml_dsa87.verify(sig, msg, key.publicKey);
	} catch {
		ok = false;
	}
	return ok ? { ok: true, present: true, verified: true, reason: 'ok', kid } : fail('pq_signature_invalid');
}

/**
 * The verification policy a well-known issuer document publishes
 * (`pqCosign` in /.well-known/create2-vanity.json), or null when it publishes none.
 * @param {object} wellKnown the parsed document
 * @returns {{ keys: object[], require: boolean } | null}
 */
export function pqPolicyFromWellKnown(wellKnown) {
	const block = wellKnown?.pqCosign;
	if (!block || !Array.isArray(block.keys)) return null;
	if (!block.keys.length && !block.required) return null;
	return { keys: block.keys, require: block.required === true };
}
