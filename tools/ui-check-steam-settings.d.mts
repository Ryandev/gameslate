export function steamSettingsProblems(
    label: string,
    m: {
        first: { inBanner: boolean; onFirstItem: boolean };
        pages: {
            id: string;
            opened: boolean;
            left: boolean;
            focus: 'control' | 'way-back' | 'none' | 'other';
            controls: number;
            reached: number;
            missing?: string[];
            gone?: string[];
        }[];
        inner: {
            found: boolean;
            focus: 'control' | 'way-back' | 'none' | 'other';
            pressed: boolean;
            kept: boolean;
            left: boolean;
        };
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
export function readControls(): {
    controls: number;
    names: string[];
    focus: string;
    index: number;
    first: { inBanner: boolean; onFirstItem: boolean };
};
