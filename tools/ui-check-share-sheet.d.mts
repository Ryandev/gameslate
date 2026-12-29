export const MIN_PX: number;
export function shareQrProblems(
    size: string,
    m: {
        qr: { width: number; height: number } | null;
        sheet: { scrolls: boolean; reachable: boolean };
    },
): string[];
export function checkShareSheet(
    engines: Record<string, unknown>,
    at: {
        game: string;
        port: number;
        expect: (label: string, ok: boolean, message: string) => void;
    },
): Promise<void>;
