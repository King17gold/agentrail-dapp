// Keccak-256 uses a 136-byte rate and Ethereum's original 0x01 padding.
const ROUND = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
  0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
  0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
  0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
  0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n
];
const ROTATION = [0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14].map(BigInt);
const rotate = (value, count) => BigInt.asUintN(64, (value << count) | (value >> (64n - count)));

export function keccak256(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const rate = 136;
  const padded = new Uint8Array(rate * (Math.floor(bytes.length / rate) + 1));
  padded.set(bytes);
  padded[bytes.length] = 1;
  padded[padded.length - 1] |= 128;
  const state = Array(25).fill(0n);
  const column = Array(5);
  const rotated = Array(25);
  for (let start = 0; start < padded.length; start += rate) {
    for (let i = 0; i < rate; i++) state[i >> 3] ^= BigInt(padded[start + i]) << BigInt(8 * (i % 8));
    for (const round of ROUND) {
      for (let x = 0; x < 5; x++) column[x] = state[x] ^ state[x + 5] ^ state[x + 10] ^ state[x + 15] ^ state[x + 20];
      for (let x = 0; x < 5; x++) {
        const theta = column[(x + 4) % 5] ^ rotate(column[(x + 1) % 5], 1n);
        for (let y = 0; y < 5; y++) {
          const i = x + 5 * y;
          rotated[y + 5 * ((2 * x + 3 * y) % 5)] = rotate(state[i] ^ theta, ROTATION[i]);
        }
      }
      for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) {
        state[x + 5 * y] = rotated[x + 5 * y] ^
          (~rotated[(x + 1) % 5 + 5 * y] & rotated[(x + 2) % 5 + 5 * y]);
      }
      state[0] ^= round;
    }
  }
  return '0x' + Array.from({ length: 32 }, (_, i) =>
    Number((state[i >> 3] >> BigInt(8 * (i % 8))) & 255n).toString(16).padStart(2, '0')).join('');
}
