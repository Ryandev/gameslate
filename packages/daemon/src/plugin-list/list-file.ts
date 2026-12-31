import { z } from 'zod';
import {
    contractProblemOfRaw,
    CREDIT_FOR_MAX,
    minSdkProblemOfRaw,
    plainTextProblem,
    PluginIdSchema,
} from '@mabelguide/sdk';
import { BUNDLE_MAX_BYTES } from '../install/fetch-plugin.js';
import {
    KnownEntryFieldsSchema,
    namesItsOwnRelease,
    OWN_RELEASE_MESSAGE,
    type KnownEntry,
} from '../install/known-plugins.js';

/*
 * The signed plugin list's files and what is in them (docs/specs/plugins-separate.md,
 * PLUGINS-14, 15). Four fixed addresses on the core's own `plugin-list` release; nothing else is
 * ever asked for, and the request has no query, cookie, referrer or body.
 */

const LIST_RELEASE = 'https://github.com/mabelguide/mabelguide/releases/download/plugin-list/';
export const LIST_ASSETS = [
    'release-key.json',
    'release-key.json.sig',
    'plugin-list.json',
    'plugin-list.json.sig',
] as const;
export type ListAsset = (typeof LIST_ASSETS)[number];
export const listAssetUrl = (name: ListAsset): string => `${LIST_RELEASE}${name}`;

export const LIST_PRODUCT = 'mabel-plugin-list';
export const MAX_LIST_BYTES = 1024 * 1024;
export const MAX_SMALL_BYTES = 4 * 1024;
/** What the player may be shown of a plugin's own words (the security design's table). */
export const MAX_SHOWN_CHARS = 120;
const MAX_LIST_PLUGINS = 200;
/* an id is read before any entry check, and a skipped one is reported: its length is bounded here */
const MAX_ID_CHARS = 64;
/** PLUGINS-19: a list expires 60 days after it was issued, never later. */
export const MAX_LIST_LIFE_MS = 60 * 24 * 60 * 60 * 1000;
/** How far ahead of this PC's clock a list's `issuedAt` may be (clocks differ by minutes; a day
 * is room for a wrong time zone, not for a list made to outlive its 60 days). */
export const ISSUED_AHEAD_TOLERANCE_MS = 24 * 60 * 60 * 1000;

/** Why a list's dates can't be right, or null: it lives longer than PLUGINS-19's 60 days, or
 * was issued well after this PC's clock. */
export function listDatesProblem(list: { issuedAt: string; expires: string }, nowMs: number) {
    const issued = Date.parse(list.issuedAt);
    if (Date.parse(list.expires) - issued > MAX_LIST_LIFE_MS) return 'lives past 60 days';
    if (issued > nowMs + ISSUED_AHEAD_TOLERANCE_MS) return 'issued in the future';
    return null;
}

const InstantSchema = z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
    .refine(t => !Number.isNaN(Date.parse(t)), 'a real time');

/* the list as a whole; each plugin is read on its own, so one bad entry costs only itself */
export const ListEnvelopeSchema = z
    .object({
        product: z.string(),
        sequence: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
        issuedAt: InstantSchema,
        expires: InstantSchema,
        plugins: z
            .array(z.object({ id: PluginIdSchema.max(MAX_ID_CHARS) }).passthrough())
            .max(MAX_LIST_PLUGINS),
    })
    .strict()
    .refine(l => new Set(l.plugins.map(p => p.id)).size === l.plugins.length, 'each plugin once');
export type ListEnvelope = z.infer<typeof ListEnvelopeSchema>;

const ListEntrySchema = KnownEntryFieldsSchema.extend({
    size: z.number().int().min(1).max(BUNDLE_MAX_BYTES),
})
    .strict()
    .refine(namesItsOwnRelease, OWN_RELEASE_MESSAGE);

/** Why one entry is not used (the list itself is still the current one). */
export type EntrySkip =
    'unknown-plugin' | 'needs-newer-mabel' | 'other-contract' | 'bad-entry' | 'bad-text';

/** Every string of an entry the player would be shown, which the plugin wrote (hostile text);
 * the permission lines are the core's, built from these words. */
function shownWords(entry: KnownEntry): Array<{ text: string; max: number }> {
    const m = entry.manifest;
    const plain = (text: string) => ({ text, max: MAX_SHOWN_CHARS });
    return [
        plain(m.name),
        ...(m.author === undefined ? [] : [plain(m.author)]),
        ...(m.credits ?? []).flatMap(c => [
            plain(c.name),
            /* a credit's "for" is allowed its own 160 (CREDIT_FOR_MAX): the pinned plugins' real
             * credits run to 151 characters, so 120 would drop every list entry of five games */
            { text: c.for, max: CREDIT_FOR_MAX },
        ]),
        ...m.games.flatMap(g => [
            plain(g.title),
            ...g.inputs.map(i => plain(i.label)),
            ...(g.builds ?? []).map(b => plain(b.name)),
        ]),
    ];
}

/** Why a shown word isn't plain text within its limit (120 characters, a credit's "for" 160), or
 * null. */
export function shownTextProblem(entry: KnownEntry): string | null {
    for (const w of shownWords(entry)) {
        const problem = plainTextProblem(w.text, w.max);
        if (problem) return problem;
    }
    return null;
}

export type ListedEntry = { entry: KnownEntry; size: number };
export type EntryRead =
    { kind: 'ok'; listed: ListedEntry } | { kind: 'skipped'; id: string; reason: EntrySkip };

/** One entry of a verified list, against the ids the core's index holds (PLUGINS-15): an id the
 * index doesn't hold, another shape, or words that aren't plain text of at most 120 characters
 * refuse that entry. */
export function readEntry(
    raw: unknown,
    pins: ReadonlyMap<string, KnownEntry>,
    id: string,
): EntryRead {
    const pin = pins.get(id);
    if (pin === undefined) return { kind: 'skipped', id, reason: 'unknown-plugin' };
    /* before the schema, as an install does: a plugin that needs a newer Mabel usually carries
     * a key this core's strict manifest schema doesn't know */
    const manifest =
        typeof raw === 'object' && raw !== null && 'manifest' in raw ? raw.manifest : null;
    if (minSdkProblemOfRaw(manifest) !== null)
        return { kind: 'skipped', id, reason: 'needs-newer-mabel' };
    if (contractProblemOfRaw(manifest) !== null)
        return { kind: 'skipped', id, reason: 'other-contract' };
    const parsed = ListEntrySchema.safeParse(raw);
    if (!parsed.success) return { kind: 'skipped', id, reason: 'bad-entry' };
    const { size, ...fields } = parsed.data;
    /* a list names no repo the index doesn't: the zip comes from the pin's own author */
    if (fields.repo !== pin.repo) return { kind: 'skipped', id, reason: 'bad-entry' };
    if (shownTextProblem(fields) !== null) return { kind: 'skipped', id, reason: 'bad-text' };
    return { kind: 'ok', listed: { entry: fields, size } };
}
