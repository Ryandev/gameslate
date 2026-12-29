export function switchSoundProblems(
    label: string,
    m: {
        steam: boolean;
        presses: {
            on: boolean;
            before: string | null;
            changedAt: number | null;
            during: { shown: string | null; notes: number };
            notes: { hz: number; shown: string | null }[];
        }[];
        real: boolean;
    },
): string[];
export function checkSteamSound(
    engines: Record<string, unknown>,
    at: {
        game: string;
        port: number;
        expect: (label: string, ok: boolean, message: string) => void;
    },
): Promise<void>;
