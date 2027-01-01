export const HIDDEN_TOO: readonly string[];
export const DROP_CAPS: readonly string[];
export function webkitNamespace(o: {
    node: string;
    binds: readonly string[];
    socketDir: string;
    script: string;
    args: readonly string[];
    browsers: string;
}): string[];
export function serveWebkit(
    root: string,
    tmpDir: string,
    spawn?: typeof import('node:child_process').spawn,
): (token: string) => Promise<{ socket: string; close(): void }>;
