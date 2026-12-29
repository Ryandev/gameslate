export interface SiteButton {
    title: string;
    reads: RegExp;
    active?: boolean;
}
export interface SiteShot {
    id: string;
    device: 'phone' | 'tablet';
    panel: string;
    checks?: readonly SiteButton[];
    quotes?: readonly string[];
}
export const DEVICES: Record<SiteShot['device'], { width: number; height: number }>;
export const SHOTS: readonly SiteShot[];
export function shotFile(shot: SiteShot): string;
export interface ShotSeen {
    buttons?: readonly ({ text: string; active: boolean } | undefined)[];
    panelText: string;
}
export function textInPicture(
    pieces: readonly { text: string; bottom: number; heardOnly: boolean }[],
    height: number,
): string;
export function shotProblems(shot: SiteShot, seen: ShotSeen): string[];
