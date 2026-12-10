# Security policy

## Reporting a vulnerability

Open a [private security advisory](https://github.com/nirholas/create2-vanity/security/advisories/new).

## The short version: there is no key here

A CREATE2 address is `keccak256(0xff ‖ deployer ‖ salt ‖ initCodeHash)[12:]`. No
private key appears in that expression, so this tool holds no secret at any
point, and neither does anyone you delegate to. The worst outcome of a hostile
or broken grinder is a salt that does not produce the claimed address, which one
keccak disproves.

That is why server-side grinding is on by default here, and why the wallet-side
sibling of this tool ([evm-vanity](https://github.com/nirholas/evm-vanity))
disables its equivalent endpoint.

## What this project does promise

| Claim | Enforced by |
| --- | --- |
| Every address it reports is re-derivable from the inputs it returns. | `create2Address`, and `create2-vanity derive` for checking by hand. |
| An attestation cannot state a false derivation. | The verifier recomputes the address from the attested salt before looking at the signature. |
| An attestation cannot claim a pattern the address lacks. | `/api/attest` refuses to sign one. |
| The deploy flow will not send into an occupied address. | The availability check is repeated immediately before signing, not only when the table was drawn. |

## What it does not promise

- **That an address is yours.** Anyone with the same deployer, init code and
  salt can deploy to the same address on any chain where it is still free. If
  that matters, use a factory that authenticates the caller (CreateX's
  permissioned modes, or your own), not the Arachnid proxy.
- **That the init code is what you think.** If the constructor arguments are
  missing from the init code you hashed, the address you ground is not the
  address you will deploy to. The tool warns loudly when it can see a
  constructor in the ABI, and cannot when it only has a hash.
- **That an ephemeral issuer key is an identity.** When `ATTESTATION_KEY` is
  unset the service mints a per-process key and says so. The derivation check in
  every attestation is unaffected.

## Cryptographic dependencies

Keccak-256 and secp256k1 come from
[@noble/hashes](https://github.com/paulmillr/noble-hashes) and
[@noble/curves](https://github.com/paulmillr/noble-curves). Nothing in this
repository implements a cryptographic primitive itself.

<!-- pq-crypto:start -->
## Cryptography and post-quantum readiness

Reviewed 2026-12-10 against NIST FIPS 203 (ML-KEM), FIPS 204 (ML-DSA) and FIPS 205 (SLH-DSA), NIST IR 8547 and NSA CNSA 2.0.

| Area | What this repository uses | Quantum status |
|---|---|---|
| Transport (Node.js) | TLS comes from the OpenSSL bundled with Node. `engines.node` is `^22.20.0 \|\| >=24.5.0`. | Node 22.20+ and 24.5+ bundle OpenSSL 3.5, which offers the hybrid X25519MLKEM768 key exchange (X25519 plus ML-KEM-768, FIPS 203) by default. Node 18 and 20 are end of life and bundle OpenSSL 3.0, which cannot negotiate it. |
| Attestation signatures | EIP-712 typed data signed with secp256k1 ECDSA (`@noble/curves`), so a contract can check it with `ecrecover`. Every attestation also carries an ML-DSA-87 (FIPS 204, the CNSA 2.0 parameter set) co-signature from `@noble/post-quantum` under the `three.ws/pq-cosign/v1` construction, covering the same 32-byte digest with the purpose and issuer bound in. | The secp256k1 signature is quantum-vulnerable and stays because the on-chain check needs it. The ML-DSA-87 co-signature sits outside the EIP-712 struct, so the document stays unforgeable off chain while either scheme holds. Verifiers reject a present-but-invalid or unknown-key co-signature, and fail an absent one when `PQ_COSIGN_REQUIRED=1`, which blocks a downgrade. |
| Issuer keys | `ATTESTATION_KEY` (secp256k1) and `ATTESTATION_PQ_SEED` (32-byte ML-DSA-87 seed) come from the environment or a secret manager. `npm run keygen` draws both from `crypto.getRandomValues` and prints them once to stdout without writing a file. Without a configured key the service mints an ephemeral pair in memory and says so. | Nothing to migrate for the seed. Keys are never logged by the server. They sign attestations only and hold no funds: a CREATE2 address involves no private key. |
| Salts and grinding | Salts come from `crypto.getRandomValues` in the browser, Node and worker grinders. Address derivation is Keccak-256 from `@noble/hashes`. | Keccak-256 keeps its security margin against quantum search. Salts are not secrets. |

Dates that apply: NIST IR 8547 (final, October 2026) deprecates quantum-vulnerable signatures and key establishment (RSA, ECDSA, EdDSA, ECDH) after 2030 and disallows them after 2035, and disallows 112-bit symmetric ciphers in 2030. CNSA 2.0 requires quantum-resistant algorithms in new US National Security System acquisitions from 2027-01-01. AES-256 and SHA-256 or stronger keep their security margin against quantum search.

Report a weakness in this section the same way as any other vulnerability. To re-run the scan: `node scripts/pq-scan.mjs <path-to-this-repo>` from [nirholas/three.ws](https://github.com/nirholas/three.ws).
<!-- pq-crypto:end -->
