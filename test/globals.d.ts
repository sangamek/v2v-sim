interface ImportMeta {
  glob(pattern: string, options: { eager: true; query: string; import: string }): Record<string, unknown>;
}
declare module 'node:crypto' {
  export function createHash(algorithm: 'sha256'): { update(data: string): ReturnType<typeof createHash>; digest(encoding: 'hex'): string };
}
