export const MONO_OK: RegExp;
export function stripMissed(onlyGames: string | undefined): string[];
export function pickedMissed(s: {
    name: string;
    cog: boolean;
    ownRed: boolean;
    accent: boolean;
    green: boolean;
}): string | null;
