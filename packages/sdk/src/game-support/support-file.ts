import { z } from 'zod';
import { type GameSupport } from './game-support.js';
import { FEATURE_LIST, featureEntries, type FeatureValue } from './support-features.js';
import {
    featureProblems,
    FeaturesSchema,
    withAppGiven,
    type Features,
} from './support-features-schema.js';
import { flagsFromStates, statesFromFlags } from './support-legacy.js';
import { supportFacts, SupportVerificationSchema } from './support-shape.js';
import { NAME_MAX_CHARS, playerText, REASON_MAX_CHARS, textField } from './support-text.js';

export { FeatureSchema, MIN_REASON_WORDS, type Feature } from './support-features-schema.js';

/*
 * A game's support record as `plugin/<game>/support.json` (docs/specs/game-support.md): what the
 * README's YAML held, except that each feature is its own entry in `features` (SUPPORT-22), and
 * the fields the YAML had no place for. The code check still compares the record with the built
 * code through `supportFromFile`, which turns the features back into the flags
 * `checkSupportAgainstCode` reads (support-legacy.ts).
 */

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

const record = () => {
    const facts = supportFacts();
    return z
        .object({
            ...facts,
            /** what to call the game on a page (Ship of Harkinian, not Ocarina of Time) */
            displayName: textField(NAME_MAX_CHARS).optional(),
            links: z.array(SupportLinkSchema).default([]),
            /** every feature of the list, by id (support-features.ts) */
            features: FeaturesSchema,
            tested: TestedSchema.optional(),
            pictures: PicturesSchema.default([]),
            /** why each `na` is so, by the feature's id */
            notInGameReasons: z.record(z.string(), playerText(REASON_MAX_CHARS)).default({}),
            /** absent: nobody has played it through, and the stars stop at 4.5 */
            playthrough: PlaythroughSchema.optional(),
        })
        .strict();
};

export const SupportFileSchema = record()
    .superRefine((file, ctx) => {
        for (const [path, message] of featureProblems(file.features, file.notInGameReasons)) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path, message });
        }
    })
    .transform(file => ({ ...file, features: withAppGiven(file.features) }));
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

/** What a moved `yes` says where the pack cannot show it. */
const MOVED_SEEN = "moved from the README's YAML, not looked at again";

/** The ids a record holds as `partial` with an empty note: the mover writes them so, for a person
 * to fill in (SUPPORT-26), and the check refuses the record until they are. */
export const unfilledNotes = (file: SupportFile): string[] =>
    Object.entries(file.features)
        .filter(([, entry]) => entry.state === 'partial' && entry.note === '')
        .map(([id]) => id);

/** The README YAML as a record: each flag's id is `yes` (true) or `no` (false), with a `seen` where
 * the pack cannot show it; every other id starts as `no`. A `partial` has an empty note, which only
 * this function writes (SUPPORT-26): the YAML never said what is there. */
export function fileFromSupport(support: GameSupport): SupportFile {
    const states = statesFromFlags(support);
    const features: Features = Object.fromEntries(
        FEATURE_LIST.map(def => {
            const state: FeatureValue = 'appGives' in def ? 'yes' : (states.get(def.id) ?? 'no');
            const seen = state === 'yes' && !def.readFromPack && !('appGives' in def);
            /* the schema wants a note on a partial: a stand-in now, emptied below */
            return [
                def.id,
                {
                    state,
                    ...(state === 'partial' ? { note: 'to be filled in' } : {}),
                    ...(seen ? { seen: MOVED_SEEN } : {}),
                },
            ];
        }),
    );
    const parsed = SupportFileSchema.parse({
        gameId: support.gameId,
        title: support.title,
        builds: support.builds,
        map: {
            status: support.map.status,
            assetSource: support.map.assetSource,
            geometry: support.map.geometry,
            layers: support.map.layers,
            actors: support.map.actors,
        },
        vitals: support.panels.vitals,
        icons: support.panels.inventory.icons,
        reference: support.panels.reference,
        features,
    });
    return {
        ...parsed,
        features: Object.fromEntries(
            Object.entries(parsed.features).map(([id, entry]) => [
                id,
                entry.state === 'partial' ? { ...entry, note: '' } : entry,
            ]),
        ),
    };
}

/** What the code check compares: the flags the features stand for, true where the game has it
 * (a `yes` or a `partial`: the pack has what the record says it half has). */
export function supportFromFile(file: SupportFile): GameSupport {
    const states = new Map<string, FeatureValue>(
        Object.entries(file.features).map(([id, entry]) => [id, entry.state]),
    );
    const flags = flagsFromStates(states);
    return {
        gameId: file.gameId,
        title: file.title,
        builds: file.builds,
        map: { ...file.map, ...flags.map },
        panels: {
            vitals: file.vitals,
            inventory: { ...flags.panels.inventory, icons: file.icons },
            missions: flags.panels.missions,
            reference: file.reference,
            timelines: flags.panels.timelines,
            ai: flags.panels.ai,
        },
    };
}

/** How much a game supports: yes over everything that counts. `na` is left out of both sides, so
 * a puzzle game with no map isn't marked down for having none. */
export function supportScore(file: SupportFile): {
    yes: number;
    counted: number;
    notInGame: number;
} {
    const states = featureEntries(file).map(e => e.state);
    const notInGame = states.filter(f => f === 'na').length;
    return {
        yes: states.filter(f => f === 'yes').length,
        counted: states.length - notInGame,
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
    const tilt = file.features['map.tilt3d']?.state;
    if ((tilt === 'yes' || tilt === 'partial') && file.map.geometry !== '3d_mesh') {
        problems.push(
            `map.tilt3d is "${tilt}" but map.geometry is "${file.map.geometry}", not "3d_mesh"`,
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
