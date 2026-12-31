export type Reached = [check: string, what: string];
export function inPart<R>(name: string, work: () => R): R;
export function currentPart(): string | undefined;
export function reach(check: string, what?: string): void;
export function reachOf(name: string | undefined): Reached[];
export function keepReach(name: string, pairs: readonly Reached[]): void;
export function reachedBy(check: string): Set<string>;
