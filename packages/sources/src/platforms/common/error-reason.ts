/* why a file read failed, by the error's code (`ENOENT`) when it has one: Node's message carries
 * the player's folders */
export function errorReason(error: unknown): string {
    if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
        return error.code;
    }
    return error instanceof Error ? error.message : String(error);
}
