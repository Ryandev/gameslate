import type { SiteButton, SiteShot } from './page.mjs';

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
