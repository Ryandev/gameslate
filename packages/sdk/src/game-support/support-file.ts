import { z } from 'zod';
import { GameSupportSchema, type GameSupport } from './game-support.js';
import { FEATURE_VALUES, featureEntries } from './support-features.js';
import { supportShape, SupportVerificationSchema } from './support-shape.js';
import { NAME_MAX_CHARS, REASON_MAX_CHARS, textField } from './support-text.js';

/*
 * A game's support record as `plugin/<game>/support.json` (docs/specs/game-support.md): the same
 * facts the README's YAML held, each feature in three words instead of two, and the fields the
 * YAML had no place for. The code check still compares the record with the built code through
 * `supportFromFile`, which turns it back into the shape `checkSupportAgainstCode` reads.
 */

/** yes: the game has it; partial: half of it; not_yet: it could and doesn't; not_in_this_game: it
 * makes no sense here (a puzzle game's map), so a score leaves it out instead of marking the game
 * down, and the record says why (`notInGameReasons`). */
export const FeatureSchema = z.enum(FEATURE_VALUES);
export type Feature = z.infer<typeof FeatureSchema>;

/** Words a reason for `not_in_this_game` must have at least: "the board is flat", not "n/a". */
export const MIN_REASON_WORDS = 2;

const wordCount = (text: string): number => text.trim().split(/\s+/).filter(Boolean).length;

/* a day that exists: 2026-02-30 is refused, not rolled over to March */
const realDay = (text: string): boolean => {
    const day = new Date(`${text}T00:00:00Z`);
    return (
        /^\d{4}-\d{2}-\d{2}$/.test(text) &&
        !Number.isNaN(day.getTime()) &&
        day.toISOString().startsWith(text)
    );
};

/** GameSlate had no player before this day, so no playthrough is dated earlier. */
export const FIRST_PLAYTHROUGH_DAY = '2020-01-01';

const PlaythroughSchema = z
    .object({
        /** the day a person finished the game with GameSlate beside them (YYYY-MM-DD) */
        date: z
            .string()
            .refine(realDay, 'must be a real day written YYYY-MM-DD')
            .refine(
                day => day >= FIRST_PLAYTHROUGH_DAY,
                `must not be before ${FIRST_PLAYTHROUGH_DAY}`,
            ),
    })
    .strict();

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

/* names that only mean a machine or a network of the reader's own */
const PRIVATE_HOST_SUFFIXES = ['.local', '.internal', '.localhost'] as const;

/* what a download of the link would be called: the path decoded (a %2E is a dot), each segment
 * without its `;params`, no trailing slash, lower case; undefined for a bad escape */
function filePath(pathname: string): string | undefined {
    let decoded = pathname;
    try {
        /* twice: a double-encoded dot is still a dot */
        for (let pass = 0; pass < 2; pass++) decoded = decodeURIComponent(decoded);
    } catch {
        /* Recovered: a bad escape is refused as the link's own problem */
        return undefined;
    }
    return decoded
        .split('/')
        .map(segment => segment.split(';')[0] ?? '')
        .join('/')
        .replace(/\/+$/, '')
        .toLowerCase();
}

/* undefined when the link may be shown, else what is wrong with it */
function linkProblem(raw: string): string | undefined {
    /* what could end a Markdown link early or start something else in it; the address is also
     * written from the parsed URL, which would drop a line break or tab silently */
    if (/[\s\p{Cc}()<>"'`\\]/u.test(raw)) {
        return 'must not hold a space, a line break, a quote, a bracket or a backslash';
    }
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
        url.hostname.endsWith('.') ||
        PRIVATE_HOST_SUFFIXES.some(suffix => url.hostname.endsWith(suffix)) ||
        /^[\d.]+$/.test(url.hostname) ||
        url.hostname.includes(':')
    ) {
        return 'must be a public web page, not a machine or an address';
    }
    const path = filePath(url.pathname);
    if (path === undefined) return 'has a bad escape in its path';
    const extension = GAME_FILE_EXTENSIONS.find(e => path.endsWith(e));
    return extension === undefined
        ? undefined
        : `is a link to a game or archive file (${extension}), never to a download`;
}

export const SupportLinkSchema = z.object({
    label: textField(NAME_MAX_CHARS),
    /** the official page of the port or the emulator */
    url: z.string().superRefine((url, ctx) => {
        const problem = linkProblem(url);
        if (problem !== undefined) ctx.addIssue({ code: z.ZodIssueCode.custom, message: problem });
    }),
});

const TestedRowSchema = z
    .object({
        version: textField(NAME_MAX_CHARS),
        system: z.enum(['linux', 'windows']),
        /** what the game runs in: RetroArch and its core, RPCS3… */
        runsIn: textField(NAME_MAX_CHARS),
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

/* the field exists and stays empty: no screenshot of a commercial game is committed anywhere, so
 * not one element is read (SUPPORT-07) */
const PicturesSchema = z.array(
    z.never({ message: 'must stay empty: no picture of a game is committed' }),
);

export const SupportFileSchema = supportShape(FeatureSchema)
    .extend({
        /** what to call the game on a page (Ship of Harkinian, not Ocarina of Time) */
        displayName: textField(NAME_MAX_CHARS).optional(),
        links: z.array(SupportLinkSchema).default([]),
        /* absent: not recorded yet, never read as "no" */
        mapType: z
            .object({ outline: FeatureSchema, flatColour: FeatureSchema, tilt3d: FeatureSchema })
            .optional(),
        fogOfWar: FeatureSchema.optional(),
        tested: TestedSchema.optional(),
        pictures: PicturesSchema.default([]),
        /** why each `not_in_this_game` is so, by the feature's path (`map.controls.tilt3d`) */
        notInGameReasons: z.record(z.string(), textField(REASON_MAX_CHARS)).default({}),
        /** absent: nobody has played it through, and the stars stop at 4.5 */
        playthrough: PlaythroughSchema.optional(),
    })
    .strict()
    .superRefine((file, ctx) => {
        const notInGame = new Set(
            featureEntries(file)
                .filter(e => e.value === 'not_in_this_game')
                .map(e => e.path),
        );
        for (const path of notInGame) {
            if (wordCount(file.notInGameReasons[path] ?? '') < MIN_REASON_WORDS) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['notInGameReasons'],
                    message: `${path} is not_in_this_game and needs a reason of at least ${MIN_REASON_WORDS} words`,
                });
            }
        }
        for (const path of Object.keys(file.notInGameReasons)) {
            if (!notInGame.has(path)) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['notInGameReasons'],
                    message: `${path} has a reason but is not marked not_in_this_game`,
                });
            }
        }
    });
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

/* the file's features turned into booleans, found by path: the record has plain words of its own
 * (`map.status: 'partial'`) that no value test can tell from a feature */
function featuresToBooleans(file: SupportFile): { map: unknown; panels: unknown } {
    const paths = new Set(featureEntries(file).map(e => e.path));
    const walk = (node: unknown, path: string): unknown => {
        if (paths.has(path)) return node === 'yes';
        if (!isRecord(node)) return node;
        return Object.fromEntries(
            Object.entries(node).map(([k, v]) => [k, walk(v, path === '' ? k : `${path}.${k}`)]),
        );
    };
    return { map: walk(file.map, 'map'), panels: walk(file.panels, 'panels') };
}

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
    return GameSupportSchema.parse({ ...file, ...featuresToBooleans(file) });
}

/** How much a game supports: yes over everything that counts. `not_in_this_game` is left out of
 * both sides, so a puzzle game with no map isn't marked down for having none. */
export function supportScore(file: SupportFile): {
    yes: number;
    counted: number;
    notInGame: number;
} {
    const features: Feature[] = featureEntries(file).map(e => e.value);
    const notInGame = features.filter(f => f === 'not_in_this_game').length;
    return {
        yes: features.filter(f => f === 'yes').length,
        counted: features.length - notInGame,
        notInGame,
    };
}

/** What the record says that must agree with the rest of the record (the code check's partner). */
export function checkSupportFileExtras(file: SupportFile, today?: string): string[] {
    const problems: string[] = [];
    if (today !== undefined && file.playthrough !== undefined && file.playthrough.date > today) {
        problems.push(
            `playthrough.date ${file.playthrough.date} is in the future (today is ${today})`,
        );
    }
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
