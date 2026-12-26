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

/* what players don't read: a file's name, an id from a spec, a word from the work */
const FILE_NAME = /\b[\w-]+\.(?:ts|tsx|js|mjs|cjs|json|md|yml|yaml|sh|wasm)\b/i;
const SPEC_ID = /\b[A-Z][A-Z0-9]+-\d+\b/;
const WORKING_WORD = /\b(?:headless|fixtures?|vitest|harness)\b/i;

/** What is wrong with a text that players read on the website, or undefined: it names no file, no
 * spec id and no working word (SUPPORT-27). */
export function playerTextProblem(text: string): string | undefined {
    if (FILE_NAME.test(text)) return 'is read by players: it must not name a file';
    if (SPEC_ID.test(text)) return 'is read by players: it must not name a spec id';
    if (WORKING_WORD.test(text)) return 'is read by players: it must not use a working word';
    return undefined;
}

/** A text field players read (a note, a `seen`, a reason): `textField`, and none of the above. */
export const playerText = (max: number) =>
    textField(max).superRefine((text, ctx) => {
        const problem = playerTextProblem(text);
        if (problem !== undefined) ctx.addIssue({ code: z.ZodIssueCode.custom, message: problem });
    });

/** Text in a Markdown cell or line: one line (white space and line breaks collapsed), and no
 * character that Markdown would read as table, link, HTML or code (backslash first, so an escape
 * is never undone by the one before it). */
export const markdownText = (text: string): string =>
    text
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/[\\|[\]<>`]/g, c => `\\${c}`);
