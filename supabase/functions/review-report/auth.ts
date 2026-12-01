export function sameSecret(actual: string, expected: string) {
  const left = new TextEncoder().encode(actual);
  const right = new TextEncoder().encode(expected);
  let different = left.length ^ right.length;
  for (let i = 0; i < right.length; i++) different |= right[i] ^ (left[i] || 0);
  return different === 0;
}
