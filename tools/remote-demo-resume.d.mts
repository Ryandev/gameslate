import type { DemoRecord } from './remote-check-resume.mjs';
import type { DemoResult, Ran } from './remote-demo.mjs';

export const NETWORK_WAIT_MS: number;
export const ASK_EVERY_MS: number;
export const ENDING_WAIT_MS: number;
type Ssh = (args: readonly string[], options: { stream: boolean }) => Ran;
export interface Link {
    wait(): Promise<boolean>;
    ask(args: readonly string[]): Promise<Ran>;
    sleep(ms: number): Promise<unknown>;
    now(): number;
}
export function linkTo(o: {
    ssh: Ssh;
    repo: string;
    log(line: string): void;
    sleep(ms: number): Promise<unknown>;
    now?: () => number;
}): Link;
export function endCutRun(
    link: Link,
    runId: string,
): Promise<
    | { kind: 'recorded'; record: DemoRecord }
    | { kind: 'never-started' | 'unrecorded' }
    | { kind: 'unknown'; why: string }
>;
export interface DemoRun {
    runId: string;
    token: string;
}
type Ended = { status: number; why: string };
export function throughDrops(o: {
    first: DemoRun;
    nextRun(): DemoRun;
    attempt(
        run: DemoRun,
        from?: string,
    ): Promise<
        | { kind: 'ended'; ran: Ended }
        | { kind: 'failed'; reason: string }
        | { kind: 'lost'; why: string; started: boolean }
    >;
    finish(run: DemoRun, ran: Ended): Promise<DemoResult>;
    link: Link;
    log(line: string): void;
}): Promise<DemoResult>;
export function sayRestarts(link: Link, runId: string, log: (line: string) => void): Promise<void>;
