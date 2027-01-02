import type { ChildProcess } from 'node:child_process';
import type { Signals } from './stop-on-signals.mjs';

export function partMaker(options: {
    launch: (engine: unknown) => Promise<{ close(): Promise<void> }>;
    chromium: unknown;
    nextPort: () => Promise<number>;
    signals: Signals;
    expect: unknown;
    outDir: string;
    start?: (
        game: string,
        port: number,
        session: string | undefined,
        hooks: { onSpawn: (stop: () => Promise<void>, force: () => void) => void },
    ) => Promise<ChildProcess>;
}): (
    name: string,
    game: string,
    check: (browser: never, demo: ChildProcess, where: never) => Promise<void>,
) => { name: string; run: () => Promise<void> };
