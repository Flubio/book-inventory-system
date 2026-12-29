/** A real EAN-13 encoder, so the barcode drawn on the page can actually be scanned. */
const L = [
  '0001101',
  '0011001',
  '0010011',
  '0111101',
  '0100011',
  '0110001',
  '0101111',
  '0111011',
  '0110111',
  '0001011',
];
const R = L.map((code) => [...code].map((bit) => (bit === '1' ? '0' : '1')).join(''));
const G = R.map((code) => [...code].reverse().join(''));
const PARITY = [
  'LLLLLL',
  'LLGLGG',
  'LLGGLG',
  'LLGGGL',
  'LGLLGG',
  'LGGLLG',
  'LGGGLL',
  'LGLGLG',
  'LGLGGL',
  'LGGLGL',
];

/** 13 digits to 95 modules, where "1" is a bar. */
export function ean13(digits) {
  const [first, ...rest] = [...digits].map(Number);
  const left = rest.slice(0, 6).map((d, i) => (PARITY[first][i] === 'L' ? L : G)[d]);
  const right = rest.slice(6).map((d) => R[d]);
  return `101${left.join('')}01010${right.join('')}101`;
}
