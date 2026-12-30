import { guard } from '@mabelguide/sdk';
/**
 * `fn`, with a file system error (anywhere in the error's cause chain: a platform wraps the one
 * it met) cut to its code, since its message names the file. A disc, like a BIOS, is named by
 * its hash or build id in drive's output, never its path or file name.
 */
export function withoutPath<T>(what: string, fn: () => T): T {
    try {
        return fn();
    } catch (e) {
        const code = fileErrorCode(e);
        guard(code === undefined, `${what} couldn't be read (${code})`);
        throw e;
    }
}

/* the code of the first file system error in the chain (Node's carry a syscall) */
function fileErrorCode(e: unknown): string | undefined {
    for (let at: unknown = e, depth = 0; at instanceof Error && depth < 10; depth++) {
        if ('syscall' in at && 'code' in at) return String(at.code);
        at = at.cause;
    }
    return undefined;
}
