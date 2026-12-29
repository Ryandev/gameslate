import fs from 'node:fs';
import { z } from 'zod';
import { PluginIdSchema } from '@gameslate/sdk';

/*
 * `plugins-wanted.json`: the installer's choice of plugins (PLUGINS-05), read once at the daemon's
 * start (PLUGINS-61). The file is the player's own choice on their own PC, but it is read like any
 * boundary: a shape that doesn't parse is a reason to say, never a guess.
 */

export const WANTED_FILE = 'plugins-wanted.json';

/* a real choice is a few hundred bytes; the file is read in full at the start */
const MAX_FILE_BYTES = 16 * 1024;

export const InstallIdSchema = z.string().regex(/^[A-Za-z0-9._-]{1,64}$/, 'is not a plain id');

/** The choice as the file holds it and `installed.json` keeps it (`chosen`, PLUGINS-26). */
export const ChoiceSchema = z.object({
    installId: InstallIdSchema,
    ids: z.array(PluginIdSchema),
});
export type Choice = z.infer<typeof ChoiceSchema>;

/** The file: the choice, and a mark saying it is no choice of the player's (PLUGINS-81): `fromZip`
 * for the zip a tester unpacks by hand, `byDefault` for the installer's "all" when nobody chose. */
const FileSchema = ChoiceSchema.extend({
    fromZip: z.literal(true).optional(),
    byDefault: z.literal(true).optional(),
});

/** What the file said: `missing` means nothing is wanted, `unreadable` installs nothing; neither
 * is ever "all" (PLUGINS-26). */
export type WantedRead =
    | { kind: 'missing' }
    | { kind: 'unreadable'; reason: string }
    | { kind: 'read'; choice: Choice; fromZip: boolean; byDefault: boolean };

const codeOf = (e: unknown): string => (e instanceof Error && 'code' in e ? String(e.code) : '');

/** Reads `file`; `maxIds` is the index's count (more ids than it holds can't be a real choice). */
export function readWantedFile(file: string, maxIds: number): WantedRead {
    let text: string;
    try {
        const found = fs.statSync(file);
        if (!found.isFile()) return { kind: 'unreadable', reason: "it isn't a file" };
        if (found.size > MAX_FILE_BYTES) {
            return { kind: 'unreadable', reason: 'the file is larger than 16 KB' };
        }
        text = fs.readFileSync(file, 'utf8');
    } catch (e) {
        if (codeOf(e) === 'ENOENT') {
            /* Recovered: no file is the designed "nothing is wanted" case (PLUGINS-26) */
            return { kind: 'missing' };
        }
        /* Reported: held as `choiceProblem`, for Settings → Plugins to say */
        return { kind: 'unreadable', reason: `the file can't be read (${codeOf(e) || 'error'})` };
    }
    let raw: unknown;
    try {
        raw = JSON.parse(text);
    } catch {
        /* Reported: held as `choiceProblem`, for Settings → Plugins to say */
        return { kind: 'unreadable', reason: "the file isn't JSON" };
    }
    const parsed = FileSchema.safeParse(raw);
    if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const where = issue?.path.join('.') || 'the file';
        return { kind: 'unreadable', reason: `${where} ${issue?.message ?? 'is not valid'}` };
    }
    const { fromZip, byDefault, ...choice } = parsed.data;
    const { ids } = choice;
    if (new Set(ids).size !== ids.length)
        return { kind: 'unreadable', reason: 'an id is repeated' };
    if (ids.length > maxIds) {
        return {
            kind: 'unreadable',
            reason: `it names more plugins than GameSlate holds (${maxIds})`,
        };
    }
    return { kind: 'read', choice, fromZip: fromZip === true, byDefault: byDefault === true };
}
