export function switchSoundProblems(
    label: string,
    m: {
        steam: boolean;
        presses: {
            on: boolean;
            changedAt: number | null;
            notes: { hz: number; at: number }[];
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
