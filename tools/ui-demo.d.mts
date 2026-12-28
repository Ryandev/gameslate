export const REMOTE_FLAG: '--remote';
export function demoPlace(
    argv: readonly string[],
    env: NodeJS.ProcessEnv,
    localEnv?: (name: string) => string | undefined,
): DemoPlace;
export type DemoPlace =
    { where: 'here'; why?: string } | { where: 'pc'; localPlugins: readonly string[] };
export function extractorGates(place: DemoPlace): boolean;
