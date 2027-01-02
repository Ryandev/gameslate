import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
    checkCatalogue,
    GameManifestSchema,
    PackDataSchema,
    spoilerProblems,
    themeProblems,
} from '@mabelguide/sdk';
import { labelsNamingUnseen, storySamples } from '@mabelguide/sdk/testing';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import plugin from './live.js';

/*
 * The pack checks see the games `live.ts` lists. A game still being built, a folder here with a
 * `pack.ts` (or the repo's `src/`, where a plugin of one game may keep it), gets them from its first line too: its catalogue fits together, its theme reads, and no
 * text it always draws names what a reveal keeps back. A game that draws some names on purpose runs
 * `spoilerProblems` in a test of its own, with those as `allowedNames`; this one then leaves it to that.
 * Why: Suikoden was built for a day with 200 such names, seen by no check (2026-12-31).
 */
const LooksLikePack = z.object({ id: z.string(), title: z.string(), catalogue: z.object({}) });
const ON_PURPOSE = 'names drawn on purpose: allow them in a spoilerProblems test of the game’s own';

/** The text of every test in a game's folder. */
const testsIn = (dir: string): string =>
    fs
        .readdirSync(dir, { recursive: true, encoding: 'utf8' })
        .filter(file => file.endsWith('.test.ts'))
        .map(file => fs.readFileSync(path.join(dir, file), 'utf8'))
        .join('\n');

/** The game's places, where its registry is committed: none for maps built on the player's PC. */
function placesOf(folder: string, id: string) {
    const file = path.join(folder, 'registry/games', id, 'manifest.json');
    if (!fs.existsSync(file)) return {};
    return GameManifestSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8'))).locations;
}

function problemsOf(candidate: unknown, ownTests: string, folder: string): string[] {
    const { success, data: pack, error } = PackDataSchema.safeParse(candidate);
    if (!success) return [error.message];
    const givenAway = ownTests.includes('spoilerProblems(') ? [] : spoilerProblems(pack.catalogue);
    const misfits = checkCatalogue(pack.catalogue);
    /* a choice above a list and a tab of Ref, over the story as the steps tell it: one that doesn't fit can't be played */
    const labels =
        misfits.length || ownTests.includes('labelsNamingUnseen(')
            ? []
            : labelsNamingUnseen(
                  pack.catalogue,
                  storySamples(pack.catalogue, placesOf(folder, pack.id)),
              ).problems;
    return [
        ...misfits,
        ...labels,
        ...givenAway,
        ...(givenAway.length ? [ON_PURPOSE] : []),
        /* one with no theme yet is told by theme.test.ts, once it is listed */
        ...(pack.theme ? themeProblems(pack.theme) : []),
    ];
}

/** The folders with a `pack.ts`: a plugin folder's own, and the `src/` beside it. */
const packFolders = (folder: string): string[] =>
    [
        ...fs.readdirSync(folder).map(name => path.join(folder, name)),
        path.join(folder, '../src'),
    ].filter(dir => fs.existsSync(path.join(dir, 'pack.ts')));

/* a new plugin's one pack is written in live.ts itself, whatever that imports */
const packInLive = (folder: string): boolean =>
    /\bcatalogue:/.test(fs.readFileSync(path.join(folder, 'live.ts'), 'utf8'));

/** What is wrong with the packs in a plugin folder that `listed` doesn't hold, a line each. */
export async function unlistedProblems(folder: string, listed: readonly string[]) {
    const dirs = packFolders(folder);
    if (dirs.length === 0 && listed.length > 0 && !packInLive(folder))
        return ['no pack.ts in a folder here or in src/, so this looked at no game'];
    const problems: string[] = [];
    for (const dir of dirs) {
        const file = path.join(dir, 'pack.ts');
        const name = path.basename(dir);
        const module: unknown = await import(/* @vite-ignore */ pathToFileURL(file).href);
        const packs = Object.values(z.object({}).passthrough().parse(module)).flatMap(value => {
            const pack = LooksLikePack.safeParse(value);
            return pack.success ? [{ id: pack.data.id, value }] : [];
        });
        if (packs.length === 0) problems.push(`${name}: its pack.ts exports no pack`);
        for (const { id, value } of packs)
            if (!listed.includes(id))
                problems.push(...problemsOf(value, testsIn(dir), folder).map(p => `${id}: ${p}`));
    }
    return problems;
}

describe('a game not listed yet', () => {
    const NAMES_BOSS = `{
        items: [], counters: [], missions: [], pinRules: [], collectibles: [], flagSets: [], inventoryLayouts: [],
        chips: [{ id: 'c', label: 'Orrin?', prompt: 'How do I beat Orrin?' }],
        reference: [{ id: 'r', title: 'Bosses', entries: [{ id: 'o', title: 'Orrin', revealWhen: { flag: 'met' } }] }],
    }`;
    const toldIn = async (files: Record<string, string>, listed: readonly string[]) => {
        const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'unlisted-games-'));
        try {
            for (const [file, text] of Object.entries({ 'plugin/live.ts': '', ...files })) {
                fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
                fs.writeFileSync(path.join(repo, file), text);
            }
            return (await unlistedProblems(path.join(repo, 'plugin'), listed)).join('\n');
        } finally {
            fs.rmSync(repo, { recursive: true });
        }
    };
    const told = (source: string, listed: readonly string[] = [], ownTest = '') =>
        toldIn(
            { 'plugin/next-game/pack.ts': source, 'plugin/next-game/pack.test.ts': ownTest },
            listed,
        );
    const pack = (more = '') =>
        `export const next = { id: 'next', title: 'Next', world: { unitsPerMeter: 1 }, catalogue: ${NAMES_BOSS}${more} };\n`;

    it('is told of a name its text gives away, unless a test of the game’s own asks', async () => {
        expect(await told(pack())).toContain('next: chip c: "Orrin?" names reference o');
        const own = "spoilerProblems(next.catalogue, { allowedNames: ['Orrin'] })";
        expect(await told(pack(), [], own)).toBe('');
    });

    it('is told of a choice above a list that names a place still to come', async () => {
        const source = pack().replace(
            'chips: [',
            `actorNotes: { file: 'a.json', reference: { id: 'e', title: 'Enemies', filters: [
                { id: 'f', label: 'Where', choices: [{ id: 'west', label: 'Arl to Besk' }] },
            ] } }, chips: [`,
        );
        const manifest = {
            schemaVersion: 1,
            gameId: 'next',
            requiresStateSchema: 2,
            capabilities: [],
            items: {},
            title: 'Next',
            locations: { besk: { name: 'Besk' } },
        };
        const files = {
            'plugin/next-game/pack.ts': source,
            'plugin/registry/games/next/manifest.json': JSON.stringify(manifest),
        };
        expect(await toldIn(files, [])).toContain(
            'next: a new game: choice e/f/west "Arl to Besk" names "Besk"',
        );
    });

    it('is told of a theme nobody can read, and of a pack that isn’t one', async () => {
        const theme = ", theme: { colors: { appBg: '#ffffff' } }";
        expect(await told(pack(theme))).toContain('next: appBg #ffffff is too light');
        expect(await told("export const next = 'soon';\n")).toBe(
            'next-game: its pack.ts exports no pack',
        );
    });

    it('is left to live.test.ts once it is listed', async () => {
        expect(await told(pack(), ['next'])).toBe('');
    });

    it('is found in the repo’s src/, where a plugin of one game may keep it', async () => {
        expect(await toldIn({ 'src/pack.ts': pack() }, [])).toContain('next: chip c: "Orrin?"');
    });

    it('is told when no pack was found to look at, but in a new plugin, whose one is in live.ts', async () => {
        const elsewhere = { 'plugin/live.ts': "import pack from '../games/doom.js';\n" };
        expect(await toldIn(elsewhere, ['doom'])).toContain('this looked at no game');
        const inLive = {
            'plugin/live.ts':
                "import { decode } from './decode.js';\nconst pack = { catalogue: {} };\n",
        };
        expect(await toldIn(inLive, ['doom'])).toBe('');
    });

    it('no such game of this plugin has a problem', async () => {
        const listed = plugin.packs.map(p => p.id);
        /* one text, not a list: vitest's summary shortens a list to "Array(1)" and hides the game */
        expect((await unlistedProblems(import.meta.dirname, listed)).join('\n')).toBe('');
    });
});
