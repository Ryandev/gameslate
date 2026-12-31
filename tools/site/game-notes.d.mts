import type { GameEntry } from './games.mjs';
/** A note: what it is about, and what to know; null is the versions line, made from the records. */
export type GameNote = readonly [title: string, text: string | null];
export function isZeldaPort(entry: GameEntry): boolean;
export function notesOf(entry: GameEntry): readonly GameNote[];
