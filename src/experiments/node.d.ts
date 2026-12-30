// Minimal hand-written Node typings: only the members the runner entry and worker use (no @types/node).
interface ImportMeta { url: string }
declare const process: {
  stdout: { write(text: string): void }; hrtime: { bigint(): bigint }; exitCode: number | undefined;
};
declare module 'node:fs' {
  export function mkdirSync(path: string, options?: { recursive?: boolean }): void;
  export function writeFileSync(path: string, data: string): void;
}
declare module 'node:url' { export function fileURLToPath(url: string): string }
declare module 'node:child_process' {
  export function execFileSync(file: string, args: string[], options?: { encoding: 'utf8'; cwd?: string }): string;
}
declare module 'node:worker_threads' {
  export class Worker {
    constructor(file: string, options?: { execArgv?: string[] });
    postMessage(value: unknown): void;
    on(event: 'message', listener: (value: unknown) => void): this;
    on(event: 'error', listener: (error: Error) => void): this;
    terminate(): Promise<number>;
  }
  export const parentPort: { postMessage(value: unknown): void; on(event: 'message', l: (value: unknown) => void): void } | null;
}
