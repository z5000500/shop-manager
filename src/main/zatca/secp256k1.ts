import { createHmac, randomBytes } from 'node:crypto'

/**
 * ECDSA on the curve secp256k1, the one ZATCA requires for the cryptographic
 * stamp (Security Features Implementation Standards §2.2). Electron's own
 * crypto (BoringSSL) does not know this curve, so the arithmetic is done here
 * with whole numbers. Hashing and HMAC still come from Node. Nonces are
 * deterministic (RFC 6979): signing needs no random numbers, and the same
 * invoice hash always gives the same stamp. The tests check every part
 * against OpenSSL.
 */
const P = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2fn
export const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n
const GX = 0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n
const GY = 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n

const mod = (a: bigint, m: bigint): bigint => {
  const r = a % m
  return r >= 0n ? r : r + m
}

/** modular inverse by the extended Euclidean algorithm */
function inverse(a: bigint, m: bigint): bigint {
  let [r0, r1] = [mod(a, m), m]
  let [s0, s1] = [1n, 0n]
  while (r1 !== 0n) {
    const q = r0 / r1
    ;[r0, r1] = [r1, r0 - q * r1]
    ;[s0, s1] = [s1, s0 - q * s1]
  }
  if (r0 !== 1n) throw new Error('no inverse')
  return mod(s0, m)
}

/** a point in Jacobian coordinates; z = 0 is the point at infinity */
type Point = { x: bigint; y: bigint; z: bigint }
const INFINITY: Point = { x: 0n, y: 1n, z: 0n }
const G: Point = { x: GX, y: GY, z: 1n }

function double(p: Point): Point {
  if (p.z === 0n || p.y === 0n) return INFINITY
  const a = mod(p.x * p.x, P)
  const b = mod(p.y * p.y, P)
  const c = mod(b * b, P)
  const d = mod(2n * (mod((p.x + b) * (p.x + b), P) - a - c), P)
  const e = mod(3n * a, P)
  const x = mod(e * e - 2n * d, P)
  return { x, y: mod(e * (d - x) - 8n * c, P), z: mod(2n * p.y * p.z, P) }
}

function add(p: Point, q: Point): Point {
  if (p.z === 0n) return q
  if (q.z === 0n) return p
  const z1z1 = mod(p.z * p.z, P)
  const z2z2 = mod(q.z * q.z, P)
  const u1 = mod(p.x * z2z2, P)
  const u2 = mod(q.x * z1z1, P)
  const s1 = mod(p.y * q.z * z2z2, P)
  const s2 = mod(q.y * p.z * z1z1, P)
  const h = mod(u2 - u1, P)
  const r = mod(s2 - s1, P)
  if (h === 0n) return r === 0n ? double(p) : INFINITY
  const hh = mod(h * h, P)
  const hhh = mod(h * hh, P)
  const v = mod(u1 * hh, P)
  const x = mod(r * r - hhh - 2n * v, P)
  return { x, y: mod(r * (v - x) - s1 * hhh, P), z: mod(h * p.z * q.z, P) }
}

function multiply(k: bigint, p: Point): Point {
  let out = INFINITY
  let base = p
  for (let n = k; n > 0n; n >>= 1n) {
    if (n & 1n) out = add(out, base)
    base = double(base)
  }
  return out
}

function affine(p: Point): { x: bigint; y: bigint } {
  if (p.z === 0n) throw new Error('point at infinity')
  const zi = inverse(p.z, P)
  const zi2 = mod(zi * zi, P)
  return { x: mod(p.x * zi2, P), y: mod(p.y * zi2 * zi, P) }
}

const toBytes = (n: bigint): Buffer => Buffer.from(n.toString(16).padStart(64, '0'), 'hex')
const toInt = (b: Uint8Array): bigint => BigInt(`0x${Buffer.from(b).toString('hex') || '0'}`)

/** a new private key: 64 hex characters, a number between 1 and the curve order */
export function newPrivateKey(): string {
  for (;;) {
    const d = toInt(randomBytes(32))
    if (d > 0n && d < N) return toBytes(d).toString('hex')
  }
}

/** the public point for a private key, as 65 bytes: 04, x, y */
export function publicKeyOf(privateHex: string): Buffer {
  const d = toInt(Buffer.from(privateHex, 'hex'))
  if (d <= 0n || d >= N) throw new Error('The private key is not valid')
  const { x, y } = affine(multiply(d, G))
  return Buffer.concat([Buffer.from([4]), toBytes(x), toBytes(y)])
}

/** RFC 6979: the nonce for a hash and a key, the same every time */
function* nonces(hash: Uint8Array, d: bigint): Generator<bigint> {
  const x = toBytes(d)
  const h = toBytes(mod(toInt(hash), N))
  let v: Buffer = Buffer.alloc(32, 1)
  let k: Buffer = Buffer.alloc(32, 0)
  const hmac = (key: Buffer, ...parts: Uint8Array[]): Buffer => {
    const m = createHmac('sha256', key)
    for (const part of parts) m.update(part)
    return m.digest()
  }
  k = hmac(k, v, Buffer.from([0]), x, h)
  v = hmac(k, v)
  k = hmac(k, v, Buffer.from([1]), x, h)
  v = hmac(k, v)
  for (;;) {
    v = hmac(k, v)
    const candidate = toInt(v)
    if (candidate > 0n && candidate < N) yield candidate
    k = hmac(k, v, Buffer.from([0]))
    v = hmac(k, v)
  }
}

/** signs a 32-byte SHA-256 digest; r and s as whole numbers */
export function signDigest(digest: Uint8Array, privateHex: string): { r: bigint; s: bigint } {
  if (digest.length !== 32) throw new Error('The digest must be 32 bytes')
  const d = toInt(Buffer.from(privateHex, 'hex'))
  const z = toInt(digest)
  for (const k of nonces(digest, d)) {
    const r = mod(affine(multiply(k, G)).x, N)
    if (r === 0n) continue
    const s = mod(inverse(k, N) * (z + r * d), N)
    if (s === 0n) continue
    // both s and N − s are valid; the smaller one is the usual canonical form
    return { r, s: s > N >> 1n ? N - s : s }
  }
  throw new Error('unreachable')
}

/** true when (r, s) is this key's signature of the digest */
export function verifyDigest(digest: Uint8Array, publicKey: Uint8Array, sig: { r: bigint; s: bigint }): boolean {
  if (publicKey.length !== 65 || publicKey[0] !== 4) return false
  const { r, s } = sig
  if (r <= 0n || r >= N || s <= 0n || s >= N) return false
  const q: Point = { x: toInt(publicKey.subarray(1, 33)), y: toInt(publicKey.subarray(33, 65)), z: 1n }
  if (mod(q.y * q.y - q.x * q.x * q.x - 7n, P) !== 0n) return false
  const w = inverse(s, N)
  const sum = add(multiply(mod(toInt(digest) * w, N), G), multiply(mod(r * w, N), q))
  if (sum.z === 0n) return false
  return mod(affine(sum).x, N) === r
}
