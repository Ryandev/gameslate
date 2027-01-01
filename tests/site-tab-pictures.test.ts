import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';
import { COMMIT, SHA256, fetchTabPictures, pictureUrl } from '../tools/site/fetch-tab-pictures.mjs';
import { galleryPages } from '../tools/site/game-page.mjs';
import { siteGames } from '../tools/site/games.mjs';
import { readPictures } from '../tools/site/pictures.mjs';
import { readSupport } from '../tools/site/support.mjs';
import { missingTabPictures } from '../tools/site/tab-pictures.mjs';

/* Where the published site's pictures of commercial games come from (docs/specs/site.md, SITE-38). */
const NAMES = Object.keys(SHA256);
interface Listed {
    file: string;
    sha256: string;
}
type Both = Record<'tablet' | 'phone', Listed>;
const VIEW_IDS = ['map', 'items', 'missions', 'manual'] as const;
/* the views a game has no agreed picture of; every other game has all four */
const WITHOUT: Record<string, readonly string[]> = {
    'paper-mario-ttyd': ['manual'],
    'sonic-adventure': ['missions', 'manual'],
};
const viewsOf = (id: string) => VIEW_IDS.filter(v => !WITHOUT[id]?.includes(v));
const GAMES = Object.entries(
    JSON.parse(
        fs.readFileSync(
            path.resolve(import.meta.dirname, '../tools/site/game-pictures.json'),
            'utf8',
        ),
    ) as Record<string, { game: Listed } & Partial<Record<(typeof VIEW_IDS)[number], Both>>>,
);
const ofGames = GAMES.flatMap(([, g]) => [
    g.game,
    ...VIEW_IDS.flatMap(v => (g[v] ? [g[v].tablet, g[v].phone] : [])),
]);
const pinned = { ...SHA256 };
const bodyOf = (name: string) => `the picture ${name}`;
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const nameIn = (url: string) => url.slice(url.lastIndexOf('/') + 1);

let parent = '';
let folder = '';
beforeEach(() => {
    parent = fs.mkdtempSync(path.join(os.tmpdir(), 'site-tab-pictures-'));
    folder = path.join(parent, 'pictures');
    /* made-up files under the real names, so the hashes compared are these files' */
    for (const n of NAMES) Object.assign(SHA256, { [n]: hash(bodyOf(n)) });
});
afterEach(() => {
    Object.assign(SHA256, pinned);
    fs.rmSync(parent, { recursive: true });
});

describe('the tab pictures the published site is given', () => {
    it('SITE-38: exactly the files the tabs and the listed games need are kept here, each by a sha256, at one whole commit', () => {
        expect([...NAMES].sort()).toEqual(
            [...missingTabPictures(null), ...ofGames.map(p => p.file)].sort(),
        );
        for (const p of ofGames) expect(pinned[p.file]).toBe(p.sha256);
        for (const h of Object.values(pinned)) expect(h).toMatch(/^[0-9a-f]{64}$/);
        expect(COMMIT).toMatch(/^[0-9a-f]{40}$/);
        for (const n of NAMES)
            expect(pictureUrl(n)).toBe(
                `https://raw.githubusercontent.com/mabelguide/site-pictures/${COMMIT}/${n}`,
            );
    });

    it('SITE-38: each is asked for by name and put in the folder, and nothing else is', async () => {
        const get = vi.fn((url: string) => Promise.resolve(new Response(bodyOf(nameIn(url)))));
        await fetchTabPictures(folder, get);
        expect(get.mock.calls.map(([url]) => url).sort()).toEqual(NAMES.map(pictureUrl).sort());
        expect(fs.readdirSync(folder).sort()).toEqual([...NAMES, 'pictures.json'].sort());
        expect(missingTabPictures(folder)).toEqual([]);
        expect(fs.readFileSync(path.join(folder, 'tab-map.webp'), 'utf8')).toBe(
            bodyOf('tab-map.webp'),
        );
    });

    it('SITE-38: a file that differs stops it, and nothing is written', async () => {
        const get = (url: string) =>
            Promise.resolve(
                new Response(
                    nameIn(url) === 'tab-map.webp' ? 'another picture' : bodyOf(nameIn(url)),
                ),
            );
        await expect(fetchTabPictures(folder, get)).rejects.toThrow(
            /^tab-map\.webp: its sha256 is/,
        );
        expect(fs.existsSync(folder)).toBe(false);
    });

    it('SITE-38: a file that is missing stops it, whatever its answer holds', async () => {
        const get = (url: string) =>
            Promise.resolve(
                new Response(bodyOf(nameIn(url)), {
                    status: nameIn(url) === 'tab-chat-phone.webp' ? 404 : 200,
                }),
            );
        await expect(fetchTabPictures(folder, get)).rejects.toThrow(
            /^tab-chat-phone\.webp: .* answered 404$/,
        );
        expect(fs.existsSync(folder)).toBe(false);
    });

    it('SITE-38: only the sixteen games the maintainer agreed to have pictures, each its own and all seen', async () => {
        /* a game is added here only once the maintainer has seen its pictures and said yes */
        expect(GAMES.map(([id]) => id).sort()).toEqual([
            '2ship2harkinian',
            'a-link-to-the-past',
            'blasphemous',
            'castlevania-sotn',
            'chrono-trigger',
            'demons-souls',
            'earthbound',
            'final-fantasy-vi',
            'final-fantasy-vii',
            'metal-gear-solid',
            'paper-mario-ttyd',
            'ship-of-harkinian',
            'silent-hill',
            'sonic-adventure',
            'super-mario-sunshine',
            'super-metroid',
        ]);
        for (const [id, g] of GAMES)
            expect([
                g.game.file,
                ...VIEW_IDS.flatMap(v => [g[v]?.tablet.file, g[v]?.phone.file]).filter(Boolean),
            ]).toEqual([
                `${id}-game.webp`,
                ...viewsOf(id).flatMap(v => [`${id}-${v}-tablet.webp`, `${id}-${v}-phone.webp`]),
            ]);
        await fetchTabPictures(folder, url => Promise.resolve(new Response(bodyOf(nameIn(url)))));
        const read = readPictures(folder);
        expect(Object.keys(read).sort()).toEqual(['doom', ...GAMES.map(([id]) => id)].sort());
        for (const [id] of GAMES)
            expect(galleryPages(read[id])).toHaveLength(1 + viewsOf(id).length);
        const known = new Set(
            siteGames(readSupport(), { readsEmulators: true }).entries.map(e => e.gameId),
        );
        expect(GAMES.filter(([id]) => !known.has(id))).toEqual([]);
    });

    it('SITE-38: with the tabs’ pictures alone, no game but Doom gets a gallery', () => {
        fs.mkdirSync(folder);
        for (const n of NAMES) fs.writeFileSync(path.join(folder, n), '');
        expect(readPictures(folder)).toEqual(readPictures(null));
    });

    it('SITE-38: the workflow brings them on every run, before it asks whether to publish and builds', () => {
        const workflow = parse(
            fs.readFileSync(
                path.resolve(import.meta.dirname, '../.github/workflows/pages.yml'),
                'utf8',
            ),
        ) as { jobs: { build: { steps: { run?: string; env?: Record<string, string> }[] } } };
        const { steps } = workflow.jobs.build;
        const at = (text: string) => steps.findIndex(s => s.run?.includes(text));
        const brings = at('tools/site/fetch-tab-pictures.mjs');
        const asks = at('tools/site/ready.mjs');
        const builds = at('yarn build:demo');
        expect(brings).toBeGreaterThan(0);
        expect(asks).toBeGreaterThan(brings);
        expect(builds).toBeGreaterThan(asks);
        const step = steps[brings];
        expect(step).not.toHaveProperty('if');
        expect(step).not.toHaveProperty('continue-on-error');
        expect(step?.run).toBe(
            'node tools/site/fetch-tab-pictures.mjs "$RUNNER_TEMP/site-pictures"',
        );
        for (const i of [asks, builds])
            expect(steps[i]?.env?.MABEL_SITE_PICTURES).toBe('${{ runner.temp }}/site-pictures');
    });
});
