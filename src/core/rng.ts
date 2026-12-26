export type Stream = 'spawn' | 'route' | 'connect' | 'channel' | 'jitter';

/** Counter-based 32-bit avalanche hash; each draw is independent of call order. */
export function random(seed: number, stream: Stream, ...keys: number[]): number {
  let x = (seed >>> 0) ^ hashText(stream);
  for (const key of keys) x = mix((x ^ Math.imul(key | 0, 0x9e3779b1)) >>> 0);
  return mix(x) / 0x1_0000_0000;
}

function hashText(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}
function mix(input: number): number {
  let x = input >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}
