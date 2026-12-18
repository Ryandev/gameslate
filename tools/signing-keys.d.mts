export const KEYS_DIR: string;
export function flags(
    args: readonly string[],
    required: readonly string[],
    optional?: readonly string[],
): Record<string, string>;
export function run(
    repoRoot: string,
    args: readonly string[],
    io: { passphrase: ((prompt: string) => Promise<string>) | null; now: () => number },
): Promise<string[]>;
