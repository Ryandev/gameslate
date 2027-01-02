export const REMOTE_FLAG: '--remote';
export function demoPlace(
    argv: readonly string[],
    env: NodeJS.ProcessEnv,
    localEnv?: (name: string) => string | undefined,
): DemoPlace;
export interface DemoPlace {
    where: 'here' | 'pc';
    localPlugins: readonly string[];
    why?: string;
}
export function unknownGames(asked: string | undefined, pluginsDir: string): string | undefined;
export function notReady(
    root: string,
    env: NodeJS.ProcessEnv,
): (dirs: readonly string[], only?: string) => string | undefined;
export const HERE_FLAG: '--here';
export function extractorGates(place: DemoPlace): boolean;
type DemoResult = import('./remote-demo.mjs').DemoResult;
export function runAt(
    place: DemoPlace,
    deps: {
        notBuilt(dirs: readonly string[], only?: string): string | undefined;
        gate(): Promise<void>;
        here(): DemoResult;
        remote(fallback: () => Promise<DemoResult>): Promise<DemoResult>;
        log(line: string): void;
    },
): Promise<DemoResult>;
