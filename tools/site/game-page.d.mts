import type { GameEntry } from './games.mjs';
import type { GamePictures, Picture } from './pictures.mjs';
export const NEEDS_NEXT: string;
export function gamePath(entry: GameEntry): string;
export function scene(
    up: string,
    pictures: { game?: Picture; tablet?: Picture; phone?: Picture },
): string;
export function galleryPages(
    pictures: GamePictures | undefined,
): { name: string; scene: { game?: Picture; tablet?: Picture; phone?: Picture } }[];
export function gameArticle(
    entry: GameEntry,
    pictures: GamePictures | undefined,
    up: string,
): string;
export function renderGamePage(entry: GameEntry, pictures: GamePictures | undefined): string;
