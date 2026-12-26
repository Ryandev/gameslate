import { z } from 'zod';
import { GameSupportSchema, type GameSupport } from './game-support.js';
import { supportShape, SupportVerificationSchema } from './support-shape.js';

/*
 * A game's support record as `plugin/<game>/support.json` (docs/specs/game-support.md): the same
 * facts the README's YAML held, each feature in three words instead of two, and the fields the
 * YAML had no place for. The code check still compares the record with the built code through
 * `supportFromFile`, which turns it back into the shape `checkSupportAgainstCode` reads.
 */

/** yes: the game has it; not_yet: it could and doesn't; not_in_this_game: it makes no sense here
 * (a puzzle game's map), so a score leaves it out instead of marking the game down. */
export const FeatureSchema = z.enum(['yes', 'not_yet', 'not_in_this_game']);
export type Feature = z.infer<typeof FeatureSchema>;

/* a link to a game or an archive of one is never a link we show (data-licensing.md) */
const GAME_FILE_EXTENSIONS = [
    '.zip',
    '.rar',
    '.7z',
    '.gz',
    '.tgz',
    '.tar',
    '.iso',
    '.bin',
    '.cue',
    '.chd',
    '.rom',
    '.z64',
    '.n64',
    '.v64',
    '.nes',
    '.sfc',
    '.smc',
    '.gb',
    '.gbc',
    '.gba',
    '.nds',
    '.exe',
    '.msi',
    '.dmg',
    '.pkg',
    '.appimage',
] as const;

/* undefined when the link may be shown, else what is wrong with it */
function linkProblem(raw: string): string | undefined {
    if (!/^https:\/\/[^/\s]/.test(raw)) return 'must be an https address with a host';
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        /* Recovered: reported as the link field's own problem, so the whole file is still read. */
        return 'is not a valid web address';
    }
    if (url.username !== '' || url.password !== '') return 'must not carry a user name or password';
    /* a public page has a name with a dot: not localhost, a bare machine name or an address */
    if (
        !url.hostname.includes('.') ||
        /^[\d.]+$/.test(url.hostname) ||
        url.hostname.includes(':')
    ) {
        return 'must be a public web page, not a machine or an address';
    }
    const path = url.pathname.toLowerCase();
    const extension = GAME_FILE_EXTENSIONS.find(e => path.endsWith(e));
    return extension === undefined
        ? undefined
        : `is a link to a game or archive file (${extension}), never to a download`;
}

export const SupportLinkSchema = z.object({
    label: z.string().min(1),
    /** the official page of the port or the emulator */
    url: z.string().superRefine((url, ctx) => {
        const problem = linkProblem(url);
        if (problem !== undefined) ctx.addIssue({ code: z.ZodIssueCode.custom, message: problem });
    }),
});

const TestedRowSchema = z
    .object({
        version: z.string().min(1),
        system: z.enum(['linux', 'windows']),
        /** what the game runs in: RetroArch and its core, RPCS3… */
        runsIn: z.string().min(1),
        how: SupportVerificationSchema,
        testedBy: z.enum(['human', 'AI']),
    })
    .superRefine((row, ctx) => {
        /* `live_played` alone doesn't say who played; human may only sit on it */
        if (row.testedBy === 'human' && row.how !== 'live_played') {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['testedBy'],
                message: `"human" needs how "live_played" (a person played it), not "${row.how}"`,
            });
        }
    });

const rowKey = (row: z.infer<typeof TestedRowSchema>): string =>
    `${row.version}\n${row.system}\n${row.runsIn}`;

const TestedSchema = z.array(TestedRowSchema).superRefine((rows, ctx) => {
    const seen = new Set<string>();
    rows.forEach((row, index) => {
        if (seen.has(rowKey(row))) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: [index],
                message: `version "${row.version}" on ${row.system} in ${row.runsIn} already has a row`,
            });
        }
        seen.add(rowKey(row));
    });
});

/* the field exists and stays empty: no screenshot of a commercial game is committed anywhere */
const PictureSchema = z.object({
    file: z.string().min(1),
    tab: z.string().min(1),
    caption: z.string().min(1),
    alt: z.string().min(1),
});

export const SupportFileSchema = supportShape(FeatureSchema)
    .extend({
        /** what to call the game on a page (Ship of Harkinian, not Ocarina of Time) */
        displayName: z.string().min(1).optional(),
        links: z.array(SupportLinkSchema).default([]),
        /* absent: not recorded yet, never read as "no" */
        mapType: z
            .object({ outline: FeatureSchema, flatColour: FeatureSchema, tilt3d: FeatureSchema })
            .optional(),
        fogOfWar: FeatureSchema.optional(),
        tested: TestedSchema.optional(),
        pictures: z.array(PictureSchema).default([]),
    })
    .strict();
export type SupportFile = z.infer<typeof SupportFileSchema>;

/** Reads a `support.json`'s text, naming every field that is wrong. */
export function parseSupportFile(text: string): SupportFile {
    let value: unknown;
    try {
        value = JSON.parse(text);
    } catch (error) {
        throw new Error(
            `support.json is not JSON: ${error instanceof Error ? error.message : String(error)}`,
            { cause: error },
        );
    }
    const parsed = SupportFileSchema.safeParse(value);
    if (!parsed.success) {
        const issues = parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ');
        throw new Error(`invalid support.json: ${issues}`);
    }
    return parsed.data;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v);

/* every flag inside a subtree changed, the rest (enum words, lists of ids) kept: the schema parse
 * after it is what says the result is whole */
function mapFlags(
    node: unknown,
    isFlag: (v: unknown) => boolean,
    change: (v: unknown) => unknown,
): unknown {
    if (isFlag(node)) return change(node);
    if (!isRecord(node)) return node;
    return Object.fromEntries(
        Object.entries(node).map(([k, v]) => [k, mapFlags(v, isFlag, change)]),
    );
}

const isBoolean = (v: unknown): boolean => typeof v === 'boolean';
const isFeature = (v: unknown): boolean => FeatureSchema.safeParse(v).success;

/** The README YAML's shape as a record: true is yes, false is not_yet (it can't know "not in this game"). */
export function fileFromSupport(support: GameSupport): SupportFile {
    const asFeature = (v: unknown) => (v === true ? 'yes' : 'not_yet');
    return SupportFileSchema.parse({
        ...support,
        map: mapFlags(support.map, isBoolean, asFeature),
        panels: mapFlags(support.panels, isBoolean, asFeature),
    });
}

/** What the code check compares: a feature is true when the record says yes, false otherwise. */
export function supportFromFile(file: SupportFile): GameSupport {
    const asBoolean = (v: unknown) => v === 'yes';
    return GameSupportSchema.parse({
        ...file,
        map: mapFlags(file.map, isFeature, asBoolean),
        panels: mapFlags(file.panels, isFeature, asBoolean),
    });
}

function collectFeatures(node: unknown, into: Feature[]): void {
    const feature = FeatureSchema.safeParse(node);
    if (feature.success) into.push(feature.data);
    else if (isRecord(node)) for (const v of Object.values(node)) collectFeatures(v, into);
}

/** How much a game supports: yes over everything that counts. `not_in_this_game` is left out of
 * both sides, so a puzzle game with no map isn't marked down for having none. */
export function supportScore(file: SupportFile): {
    yes: number;
    counted: number;
    notInGame: number;
} {
    const features: Feature[] = [];
    for (const part of [file.map, file.panels, file.mapType, file.fogOfWar]) {
        collectFeatures(part, features);
    }
    const notInGame = features.filter(f => f === 'not_in_this_game').length;
    return {
        yes: features.filter(f => f === 'yes').length,
        counted: features.length - notInGame,
        notInGame,
    };
}

/** What the record says that must agree with the rest of the record (the code check's partner). */
export function checkSupportFileExtras(file: SupportFile): string[] {
    const problems: string[] = [];
    if (file.mapType?.tilt3d === 'yes' && file.map.geometry !== '3d_mesh') {
        problems.push(
            `mapType.tilt3d is "yes" but map.geometry is "${file.map.geometry}", not "3d_mesh"`,
        );
    }
    return problems;
}

/*
 * The file as prettier prints JSON (2 spaces, 100 columns): a repo that formats its JSON stays
 * clean. Objects and lists of objects always open out; a list of plain values shares a line when
 * it fits.
 */
const WIDTH = 100;
const isScalar = (v: unknown): boolean => !Array.isArray(v) && !isRecord(v);

function printJson(value: unknown, indent: string, used: number): string {
    const inner = `${indent}  `;
    if (Array.isArray(value)) {
        if (value.length === 0) return '[]';
        if (value.every(isScalar)) {
            const line = `[${value.map(v => JSON.stringify(v)).join(', ')}]`;
            /* one more column for the comma after it */
            if (used + line.length + 1 <= WIDTH) return line;
        }
        const items = value.map(v => `${inner}${printJson(v, inner, inner.length)}`);
        return `[\n${items.join(',\n')}\n${indent}]`;
    }
    if (isRecord(value)) {
        const entries = Object.entries(value).filter(([, v]) => v !== undefined);
        if (entries.length === 0) return '{}';
        const lines = entries.map(([k, v]) => {
            const key = `${inner}${JSON.stringify(k)}: `;
            return `${key}${printJson(v, inner, key.length)}`;
        });
        return `{\n${lines.join(',\n')}\n${indent}}`;
    }
    return JSON.stringify(value);
}

/** The text of a `support.json` for this record. */
export function formatSupportJson(file: SupportFile): string {
    return `${printJson(file, '', 0)}\n`;
}
