// Microsoft QuickXorHash. Byte i is XORed in at bit (i*11) mod 160, so data can first be folded into 160 bytes.
export class QuickXorHash {
  constructor() { this.fold = new Uint8Array(160); this.n = 0 }
  update(b) { const f = this.fold; let p = this.n % 160; for (let i = 0; i < b.length; i++) { f[p] ^= b[i]; if (++p === 160) p = 0 } this.n += b.length; return this }
  digest() {
    const o = new Uint8Array(20)
    for (let i = 0; i < 160; i++) { const bit = (i * 11) % 160, at = bit >> 3, v = this.fold[i] << (bit & 7); o[at] ^= v & 255; o[(at + 1) % 20] ^= v >> 8 }
    let n = this.n; for (let i = 12; i < 20; i++) { o[i] ^= n % 256; n = Math.floor(n / 256) }
    return btoa(String.fromCharCode(...o))
  }
}
