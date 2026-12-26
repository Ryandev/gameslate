import { z } from 'zod';

/*
 * Free text in a support record that ends up in a README: how long it may be, what it may not hold,
 * and how it is written into a Markdown cell or line (docs/specs/game-support.md, SUPPORT-17).
 */

export const GAME_SUPPORT_START = '<!-- gameslate:game-support:start -->';
export const GAME_SUPPORT_END = '<!-- gameslate:game-support:end -->';

/** The longest a name, label, version or what-it-runs-in may be (characters). */
export const NAME_MAX_CHARS = 120;
/** The longest a reason for `not_in_this_game` may be (characters). */
export const REASON_MAX_CHARS = 400;

/** What a game's folder name and id may not be: a path (`/`, `\`, `..`) or hidden (a leading dot). */
export const isSafeGameId = (id: string): boolean =>
    id.length > 0 && !/[/\\]/.test(id) && !id.includes('..') && !id.startsWith('.');

/* the generated block's own markers, or anything shaped like them, in a text field */
const MARKER = /gameslate:game-support/i;

/** A text field of a record: at most `max` characters, never the block's markers. */
export const textField = (max: number) =>
    z
        .string()
        .min(1)
        .max(max)
        .refine(text => !MARKER.test(text), 'must not hold the README block markers');

/** Text in a Markdown cell or line: one line (white space and line breaks collapsed), and no
 * character that Markdown would read as table, link, HTML or code (backslash first, so an escape
 * is never undone by the one before it). */
export const markdownText = (text: string): string =>
    text
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/[\\|[\]<>`]/g, c => `\\${c}`);
