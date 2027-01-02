export const STOP_SIGNALS: readonly string[];
export const EXIT_CODES: Record<string, number>;
export function stopOnSignals(options?: {
    target?: {
        on(signal: string, handler: () => void): unknown;
        off(signal: string, handler: () => void): unknown;
    };
    exit?: (code: number) => void;
    say?: (text: string) => void;
}): { add(stop: () => Promise<void> | void): () => void; remove(): void };
