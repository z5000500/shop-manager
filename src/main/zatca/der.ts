/**
 * The small part of ASN.1 DER that a certificate request and a certificate
 * need: writing nested values, and reading them back. No library.
 */

function lengthBytes(n: number): number[] {
  if (n < 0x80) return [n]
  const out: number[] = []
  for (let v = n; v > 0; v = Math.floor(v / 256)) out.unshift(v % 256)
  return [0x80 | out.length, ...out]
}

export function tlv(tag: number, ...parts: Uint8Array[]): Buffer {
  const body = Buffer.concat(parts)
  return Buffer.concat([Buffer.from([tag, ...lengthBytes(body.length)]), body])
}

export const seq = (...parts: Uint8Array[]) => tlv(0x30, ...parts)
export const set = (...parts: Uint8Array[]) => tlv(0x31, ...parts)
export const utf8 = (s: string) => tlv(0x0c, Buffer.from(s, 'utf8'))
export const printable = (s: string) => tlv(0x13, Buffer.from(s, 'latin1'))
export const octets = (b: Uint8Array) => tlv(0x04, b)
/** a bit string of whole bytes */
export const bits = (b: Uint8Array) => tlv(0x03, Buffer.from([0]), b)
/** [n] wrapping other values (constructed, context-specific) */
export const context = (n: number, ...parts: Uint8Array[]) => tlv(0xa0 | n, ...parts)

export function integer(n: bigint): Buffer {
  if (n < 0n) throw new Error('negative integers are not needed here')
  let hex = n.toString(16)
  if (hex.length % 2) hex = `0${hex}`
  if (parseInt(hex.slice(0, 2), 16) & 0x80) hex = `00${hex}`
  return tlv(0x02, Buffer.from(hex, 'hex'))
}

export function oid(dotted: string): Buffer {
  const arcs = dotted.split('.').map(Number)
  const out: number[] = [arcs[0] * 40 + arcs[1]]
  for (const arc of arcs.slice(2)) {
    const part: number[] = [arc % 128]
    for (let v = Math.floor(arc / 128); v > 0; v = Math.floor(v / 128)) part.unshift((v % 128) | 0x80)
    out.push(...part)
  }
  return tlv(0x06, Buffer.from(out))
}

/* ------------------------------ reading ------------------------------ */

export interface DerNode {
  tag: number
  /** the value's own bytes, without tag and length */
  body: Buffer
  /** tag, length and value together */
  raw: Buffer
  /** the values inside, for constructed ones */
  children: DerNode[]
}

export class DerError extends Error {}

function readOne(buf: Buffer, at: number): { node: DerNode; next: number } {
  if (at + 2 > buf.length) throw new DerError('cut short')
  const tag = buf[at]
  let len = buf[at + 1]
  let head = 2
  if (len & 0x80) {
    const count = len & 0x7f
    if (count === 0 || count > 4 || at + 2 + count > buf.length) throw new DerError('bad length')
    len = 0
    for (let i = 0; i < count; i++) len = len * 256 + buf[at + 2 + i]
    head = 2 + count
  }
  const end = at + head + len
  if (end > buf.length) throw new DerError('cut short')
  const body = buf.subarray(at + head, end)
  const node: DerNode = { tag, body, raw: buf.subarray(at, end), children: [] }
  if (tag & 0x20) {
    for (let p = 0; p < body.length; ) {
      const inner = readOne(body, p)
      node.children.push(inner.node)
      p = inner.next
    }
  }
  return { node, next: end }
}

export function parseDer(buf: Uint8Array): DerNode {
  const b = Buffer.from(buf)
  const { node, next } = readOne(b, 0)
  if (next !== b.length) throw new DerError('extra bytes after the value')
  return node
}

export function readOid(node: DerNode): string {
  if (node.tag !== 0x06 || !node.body.length) throw new DerError('not an object identifier')
  const arcs: number[] = [Math.floor(node.body[0] / 40), node.body[0] % 40]
  let v = 0
  for (const byte of node.body.subarray(1)) {
    v = v * 128 + (byte & 0x7f)
    if (!(byte & 0x80)) {
      arcs.push(v)
      v = 0
    }
  }
  return arcs.join('.')
}

export const readInteger = (node: DerNode): bigint => {
  if (node.tag !== 0x02) throw new DerError('not an integer')
  return BigInt(`0x${node.body.toString('hex') || '0'}`)
}

/** text of any of the string types a name may use */
export function readText(node: DerNode): string {
  if (node.tag === 0x1e) {
    // BMPString: two bytes per character, big end first
    let s = ''
    for (let i = 0; i + 1 < node.body.length; i += 2) s += String.fromCharCode(node.body.readUInt16BE(i))
    return s
  }
  return node.body.toString(node.tag === 0x0c ? 'utf8' : 'latin1')
}

/** UTCTime (two-digit year) or GeneralizedTime */
export function readTime(node: DerNode): Date {
  const s = node.body.toString('latin1')
  const full = node.tag === 0x17 ? `${Number(s.slice(0, 2)) < 50 ? '20' : '19'}${s}` : s
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?Z$/.exec(full)
  if (!m) throw new DerError('not a time')
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] ?? 0)))
}
