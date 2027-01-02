export function makeHome(input: {
    data: string | undefined;
    signals: { add(stop: () => Promise<void> | void): () => void };
    tmp?: string;
}): { home: string; release(): void };
