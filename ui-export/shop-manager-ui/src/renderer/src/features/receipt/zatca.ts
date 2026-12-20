/**
 * ZATCA (Saudi e-invoicing) phase-1 QR payload: TLV fields, base64.
 * 1 seller name · 2 VAT number · 3 timestamp · 4 total incl. VAT · 5 VAT total.
 * Phase-2 (cryptographic stamp, XML, Fatoora integration) is a back-end
 * decision that is still open — this is NOT a compliance claim.
 */
function tlv(tag: number, value: string): number[] {
  const bytes = Array.from(new TextEncoder().encode(value))
  return [tag, bytes.length, ...bytes]
}

export function zatcaPhase1Payload(p: { seller: string; vatNumber: string; timestamp: string; total: string; vat: string }): string {
  const bytes = [...tlv(1, p.seller), ...tlv(2, p.vatNumber), ...tlv(3, p.timestamp), ...tlv(4, p.total), ...tlv(5, p.vat)]
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin)
}
