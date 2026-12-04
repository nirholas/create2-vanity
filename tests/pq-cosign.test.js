/**
 * The ML-DSA-87 co-signature keeps an attestation unforgeable if secp256k1
 * falls. These tests pin the policy: a valid co-signature passes under a
 * published key, every forgery or downgrade fails once the verifier has the
 * keys, and the EIP-712 digest (what contracts check) never changes.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { secp256k1 } from '@noble/curves/secp256k1.js';

import { buildAttestation, signAttestation, verifyAttestation, attestationDigest, checkPqCosign } from '../src/attestation.js';
import { addressFromPrivateKey, eip55Checksum } from '../src/address.js';
import {
	pqSignerFromSeed, pqKeyId, pqCosignMessage, evaluatePqCosign, normalizePqKeys, pqPolicyFromWellKnown,
	ATTESTATION_PQ_PURPOSE, PQ_SIGNATURE_BYTES, fromBase64url, toBase64url,
} from '../src/pq-cosign.js';

const seed = (byte) => new Uint8Array(32).fill(byte);
const signer = pqSignerFromSeed(seed(7));
const otherSigner = pqSignerFromSeed(seed(9));
const policy = (extra = {}) => ({ keys: [signer.published()], ...extra });

const ARACHNID = '0x4e59b44847b379578588920ca78fbf26c0b4956c';
const HASH = '0x30f9d9020bf9622bbe7f8a1625d447efe350dfafd0a91e6dbd62d56547db835f';
const SALT = '0xfc1ecd1953bb17cf798c1eaeed287873008f3a3038f438e9e74c3b33ce370ef5';

function signed({ pq = signer, attempts = 4_294_967_296 } = {}) {
	const issuerKey = secp256k1.utils.randomSecretKey();
	const core = buildAttestation({ deployer: ARACHNID, salt: SALT, initCodeHash: HASH, pattern: { prefix: '00000000' }, attempts });
	return { core, doc: signAttestation({ core, signingKey: issuerKey, pq }) };
}

const pqCheck = (result) => result.checks.find((c) => c.id === 'pqCosign');

test('key generation is deterministic from the seed and the kid binds the public key', () => {
	assert.equal(pqSignerFromSeed(seed(7)).kid, signer.kid);
	assert.notEqual(otherSigner.kid, signer.kid);
	assert.equal(pqKeyId(signer.publicKey), signer.kid);
	assert.match(signer.kid, /^mldsa87:[0-9a-f]{32}$/);
	assert.throws(() => pqSignerFromSeed(new Uint8Array(31)), /32 bytes/);
});

test('a co-signed attestation verifies under the published key', () => {
	const { doc } = signed();
	assert.deepEqual(Object.keys(doc.pq).sort(), ['alg', 'kid', 'sig', 'v']);
	assert.equal(fromBase64url(doc.pq.sig).length, PQ_SIGNATURE_BYTES);
	const result = verifyAttestation(doc, { issuers: [doc.issuer], pq: policy({ require: true }) });
	assert.equal(result.valid, true, JSON.stringify(result.checks.filter((c) => !c.pass)));
	assert.equal(pqCheck(result).pass, true);
});

test('the co-signature does not change the EIP-712 digest or the secp256k1 signature', () => {
	const { core, doc } = signed();
	const plain = signAttestation({ core, signingKey: secp256k1.utils.randomSecretKey() });
	assert.equal(toBase64url(attestationDigest(doc)), toBase64url(attestationDigest(core)));
	assert.equal(plain.pq, undefined);
	assert.equal(verifyAttestation(doc, { issuers: [doc.issuer] }).checks.find((c) => c.id === 'signature').pass, true);
});

test('a co-signature under an unpublished key fails', () => {
	const { doc } = signed({ pq: otherSigner });
	const result = verifyAttestation(doc, { issuers: [doc.issuer], pq: policy() });
	assert.equal(result.valid, false);
	assert.match(pqCheck(result).detail, /pq_key_unknown/);
});

test('a co-signature lifted onto a document naming another issuer fails', () => {
	const { doc } = signed();
	const lifted = { ...doc, issuer: eip55Checksum(addressFromPrivateKey(secp256k1.utils.randomSecretKey())) };
	const r = checkPqCosign(lifted, policy());
	assert.equal(r.pass, false);
	assert.match(r.detail, /pq_signature_invalid/);
});

test('a co-signature replayed onto a different attestation fails', () => {
	const a = signed().doc;
	const b = signed({ attempts: 7 }).doc;
	const r = checkPqCosign({ ...b, issuer: a.issuer, pq: a.pq }, policy());
	assert.equal(r.pass, false);
});

test('a tampered signature fails as invalid, a truncated one as malformed', () => {
	const { doc } = signed();
	const bytes = fromBase64url(doc.pq.sig);
	bytes[100] ^= 1;
	assert.match(checkPqCosign({ ...doc, pq: { ...doc.pq, sig: toBase64url(bytes) } }, policy()).detail, /pq_signature_invalid/);
	assert.match(checkPqCosign({ ...doc, pq: { ...doc.pq, sig: doc.pq.sig.slice(0, 40) } }, policy()).detail, /pq_malformed/);
	assert.match(checkPqCosign({ ...doc, pq: { ...doc.pq, alg: 'Ed25519' } }, policy()).detail, /pq_unsupported/);
});

test('stripping the co-signature fails when the verifier requires one (downgrade defence)', () => {
	const { doc } = signed();
	const { pq: _dropped, ...stripped } = doc;
	const required = verifyAttestation(stripped, { issuers: [doc.issuer], pq: policy({ require: true }) });
	assert.equal(required.valid, false);
	assert.match(pqCheck(required).detail, /required but missing/);
	// Not required: an attestation from before the rollout still verifies.
	const optional = verifyAttestation(stripped, { issuers: [doc.issuer], pq: policy() });
	assert.equal(optional.valid, true);
	assert.equal(pqCheck(optional), undefined);
});

test('without published keys the co-signature is reported but does not decide validity', () => {
	const { doc } = signed();
	const result = verifyAttestation(doc, { issuers: [doc.issuer] });
	assert.equal(result.valid, true);
	assert.equal(pqCheck(result).pass, false);
	assert.match(pqCheck(result).detail, /well-known/);
});

test('the signed bytes are domain separated by version, purpose and issuer', () => {
	const msg = new Uint8Array([1, 2, 3]);
	const bytes = pqCosignMessage({ purpose: ATTESTATION_PQ_PURPOSE, issuer: '0xabc', message: msg });
	assert.equal(new TextDecoder().decode(bytes.subarray(0, bytes.length - 3)), `three.ws/pq-cosign/v1\n${ATTESTATION_PQ_PURPOSE}\n0xabc\n`);
	assert.throws(() => pqCosignMessage({ purpose: 'other', issuer: '0xabc', message: msg }), /unknown co-signature purpose/);
	assert.throws(() => pqCosignMessage({ purpose: ATTESTATION_PQ_PURPOSE, issuer: '0xa\nb', message: msg }), /single-line/);
	assert.equal(evaluatePqCosign(undefined, { purpose: ATTESTATION_PQ_PURPOSE, issuer: '0xabc', message: msg }, { keys: [], require: true }).reason, 'pq_required');
});

test('a published key list with a mismatched kid is dropped, and the well-known policy is read', () => {
	const tampered = { ...signer.published(), kid: otherSigner.kid };
	assert.deepEqual(normalizePqKeys([tampered]), []);
	assert.equal(normalizePqKeys([signer.published()])[0].kid, signer.kid);
	assert.equal(pqPolicyFromWellKnown({}), null);
	assert.equal(pqPolicyFromWellKnown({ pqCosign: { keys: [], required: false } }), null);
	assert.deepEqual(pqPolicyFromWellKnown({ pqCosign: { keys: [signer.published()], required: true } }), { keys: [signer.published()], require: true });
});
