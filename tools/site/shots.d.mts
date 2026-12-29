export interface SiteButton {
    title: string;
    reads: RegExp;
    active?: boolean;
}
export interface SiteShot {
    id: string;
    device: 'phone' | 'tablet';
    panel: string;
    toggles?: readonly SiteButton[];
    checks?: readonly SiteButton[];
    quotes?: readonly string[];
    packQuotes?: readonly string[];
    above?: string;
    height?: number;
}
export const DEVICES: Record<SiteShot['device'], { width: number; height: number }>;
export const SHOTS: readonly SiteShot[];
export function shotFile(shot: SiteShot): string;
export interface ShotSeen {
    buttons?: readonly ({ text: string; active: boolean } | undefined)[];
    panelText: string;
    packText: string;
    aboveTop?: number;
}
export function shotButtons(shot: SiteShot): readonly SiteButton[];
export function textInPicture(
    pieces: readonly { text: string; bottom: number; heardOnly: boolean }[],
    height: number | undefined,
): string;
export function shotProblems(shot: SiteShot, seen: ShotSeen): string[];
