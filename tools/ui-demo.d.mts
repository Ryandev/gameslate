export const REMOTE_FLAG: '--remote';
export function demoPlace(
    argv: readonly string[],
    env: NodeJS.ProcessEnv,
    localEnv?: (name: string) => string | undefined,
): { where: 'here' | 'pc'; why?: string };
