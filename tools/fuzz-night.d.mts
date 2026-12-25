export function nightlySeed(now?: Date): number;
export function chooseSeed(override: string | undefined, now?: Date): number;
export function chooseRuns(override: string | undefined): number;
export function selectedNothing(log: string): boolean;
export function counterexamples(log: string): string[];
export function failingFiles(log: string): string[];
export function failureReport(seed: number, log: string): { title: string; body: string };
