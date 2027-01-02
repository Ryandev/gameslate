export const STOP_SIGNALS: readonly string[];
export const EXIT_CODES: Record<string, number>;
export const OWN_SIGNALS: { handleSIGINT: false; handleSIGTERM: false; handleSIGHUP: false };
export interface Signals {
    add(stop: () => Promise<void> | void, force?: () => void): () => void;
    first(fn: () => void): void;
    readonly isStopping: boolean;
    remove(): void;
}
export function stopOnSignals(options?: {
    target?: {
        on(signal: string, handler: () => void): unknown;
        off(signal: string, handler: () => void): unknown;
    };
    exit?: (code: number) => void;
    say?: (text: string) => void;
}): Signals;
