import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { parserWords } from './reading-consents.js';

/*
 * `<configDir>/reading-blocks.json` on its own: its shape and how it is read (docs/specs/settings.md,
 * SETTINGS-73..77). The folders it holds are the per-folder switches; its old game list is read by
 * the migration only (SETTINGS-266). An absent file is nothing blocked (first run); one that can't
 * be read or doesn't parse is a problem, never read as nothing blocked (SETTINGS-76).
 */

export const BLOCKS_FILE = 'reading-blocks.json';

/** The most entries it keeps (SETTINGS-76): a block only names something a plugin offers, so this is
 * far above any real list. */
export const MAX_BLOCKS = 500;
export const MAX_GAME_ID = 200;
export const MAX_FOLDER = 1000;

const BlocksSchema = z.object({
    games: z.array(z.string().min(1).max(MAX_GAME_ID)).max(MAX_BLOCKS),
    folders: z.array(z.string().min(1).max(MAX_FOLDER)).max(MAX_BLOCKS),
});
export type Blocks = z.infer<typeof BlocksSchema>;

/** Why nothing is read while the file can't be used, in fixed words: the path and the parser's
 * text go to the log. */
export const BLOCKS_UNREADABLE =
    "Can't read what you blocked GameSlate from reading: can't be read";
export const BLOCKS_DAMAGED = "Can't read what you blocked GameSlate from reading: damaged";
export const BLOCKS_UNWRITABLE = "Can't save what you blocked GameSlate from reading";

export type BlocksRead =
    { kind: 'ok'; blocks: Blocks } | { kind: 'problem'; reason: string; detail: string };

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const NONE: Blocks = { games: [], folders: [] };

export function loadBlocks(file: string): BlocksRead {
    let text: string;
    try {
        text = fs.readFileSync(file, 'utf8');
    } catch (e) {
        /* Recovered: no file is the first run, nothing blocked */
        if (e instanceof Error && 'code' in e && e.code === 'ENOENT')
            return { kind: 'ok', blocks: NONE };
        return { kind: 'problem', reason: BLOCKS_UNREADABLE, detail: errorText(e) };
    }
    let detail: string;
    try {
        const parsed = BlocksSchema.safeParse(JSON.parse(text));
        if (parsed.success) return { kind: 'ok', blocks: parsed.data };
        const issue = parsed.error.issues[0];
        detail = issue ? `${issue.code} at ${issue.path.join('.') || 'the top'}` : 'invalid';
    } catch (e) {
        /* Reported: the file is damaged, which blocks everything and says why */
        detail = parserWords(e);
    }
    return { kind: 'problem', reason: BLOCKS_DAMAGED, detail };
}

/** What the file holds, read on its own (the migration reads its old game list): the lists, or why
 * it can't be used. Logs nothing. */
export function readBlocksFile(
    configDir: string,
):
    | { kind: 'ok'; games: string[]; folders: string[] }
    | { kind: 'problem'; reason: string; detail: string } {
    const loaded = loadBlocks(path.join(configDir, BLOCKS_FILE));
    return loaded.kind === 'ok' ? { kind: 'ok', ...loaded.blocks } : loaded;
}
