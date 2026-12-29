export function steamSettingsProblems(
    label: string,
    m: {
        first: { inBanner: boolean; onFirstItem: boolean };
        pages: {
            id: string;
            focus: 'control' | 'way-back' | 'none' | 'other';
            controls: number;
            reached: number;
            missing?: string[];
        }[];
        inner: { found: boolean; focus: 'control' | 'way-back' | 'none' | 'other' };
        sw: { found: boolean; changed: boolean; kept: boolean };
    },
): string[];
export function checkSteamSettings(
    engines: Record<string, unknown>,
    at: {
        game: string;
        port: number;
        expect: (label: string, ok: boolean, message: string) => void;
    },
): Promise<void>;
