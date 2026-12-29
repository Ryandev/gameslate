export const STEAM_ART_FOLDER: string;
export const STEAM_ART_RECORD: string;
export const STEAM_ART_DESIGNS: string[];
export const STEAM_ART: Record<
    string,
    { width: number; height: number; clear: boolean; body: string }
>;
export const STEAM_ART_KINDS: string[];
export function steamArtFile(kind: string): string;
export function mapOf(iconSvg: string): string;
