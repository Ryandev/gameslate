// @vitest-environment jsdom
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { FEATURE_LIST } from '../packages/sdk/src/game-support/support-features.js';
import { WINDOWS_PROGRAMS } from '../packages/daemon/src/attach/windows-programs.js';
import { galleryPages, gamePath, renderGamePage } from '../tools/site/game-page.mjs';
import { notesOf } from '../tools/site/game-notes.mjs';
import {
    inWords,
    siteGames,
    windowsPcGames,
    windowsReads,
    type GameEntry,
} from '../tools/site/games.mjs';
import KNOWN from '../packages/daemon/src/install/known-plugins.json' with { type: 'json' };
import { renderSitePage } from '../tools/site/page.mjs';
import { readPictures } from '../tools/site/pictures.mjs';
import { renderFaqPage } from '../tools/site/faq.mjs';
import { readSupport, type SupportData, type SupportGame } from '../tools/site/support.mjs';

/* The site's list of games and each game's page (docs/specs/site.md, SITE-10, 11, 24, 26). */
const ROOT = path.resolve(import.meta.dirname, '..');
const support = readSupport();
const READS = { readsEmulators: true };
const NOT_YET = { readsEmulators: false };
const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');
const words = (el: Element | null | undefined) =>
    (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const { systems, entries, count } = siteGames(support, READS);
const entry = (slug: string): GameEntry => {
    const e = entries.find(x => x.slug === slug);
    if (!e) throw new Error(`no ${slug} on the list`);
    return e;
};
const pageOf = (e: GameEntry) => parse(renderGamePage(e, undefined));

/* a made-up plugin with one game, for the rules */
const made = (over: Partial<SupportGame>, pluginId = 'n64'): SupportData => ({
    release: 'main',
    plugins: [
        {
            id: pluginId,
            repo: 'someone/made-up',
            version: '1.0.0',
            games: [
                {
                    gameId: 'made-up',
                    title: 'Made Up',
                    source: 'record',
                    path: 'plugin/made-up/README.md',
                    builds: [{ id: 'a', label: 'US ROM', verification: 'live_route' }],
                    features: { yes: [], partial: {}, no: [], na: [] },
                    ...over,
                },
            ],
        },
    ],
});

describe("the front page's games", () => {
    const doc = parse(renderSitePage(support, READS));
    const rows = [...doc.querySelectorAll('.sys details')].map(d => ({
        system: words(d.querySelector('.sn')),
        count: words(d.querySelector('.num')),
        games: [...d.querySelectorAll('li a')].map(a => ({
            title: words(a.querySelector('span')),
            href: a.getAttribute('href'),
            stars: a.querySelector('.stars')?.getAttribute('aria-label'),
        })),
    }));

    it('SITE-10: lists every game of the plugins, and no other, and counts each once', () => {
        /* worked out here from the file, not through the page's own code */
        const games = support.plugins.flatMap(p => p.games);
        expect(games.length).toBeGreaterThan(50);
        expect(new Set(entries.map(e => e.gameId))).toEqual(new Set(games.map(g => g.gameId)));
        expect(count).toBe(games.length);
        expect(words(doc.querySelector('#count'))).toBe(String(games.length));
        expect(doc.querySelector('#games h2')?.getAttribute('aria-label')).toBe(
            `${games.length} games supported`,
        );
        expect(rows.flatMap(r => r.games)).toHaveLength(entries.length);
        for (const r of rows) expect(r.count).toBe(String(r.games.length));
        /* however it was tested: the game's own page says how */
        const only = (verification: string) =>
            siteGames(made({ builds: [{ id: 'a', label: 'US ROM', verification }] }), READS).count;
        const all = [
            'live_played',
            'live_route',
            'tas_verified',
            'shared_save',
            'attract_only',
            'unit_only',
        ];
        expect(all.map(only)).toEqual(all.map(() => 1));
    });

    it('SITE-10: every game of the support data has its row and its page, under its own name', () => {
        const titles = rows.flatMap(r => r.games.map(g => g.title));
        for (const g of support.plugins.flatMap(p => p.games)) {
            const mine = entries.filter(e => e.gameId === g.gameId);
            expect(mine.length, g.gameId).toBeGreaterThan(0);
            for (const e of mine) {
                expect(titles).toContain(e.title);
                expect(words(pageOf(e).querySelector('#game-title'))).toBe(e.title);
                expect(e.links.length, e.title).toBeGreaterThan(0);
            }
        }
    });

    it('SITE-10: a port that also reads the cartridge is under both systems, with each one’s builds', () => {
        const both = entries.filter(e => e.gameId === 'ship-of-harkinian');
        expect(both.map(e => [e.system, e.title])).toEqual([
            ['PC', 'Ship of Harkinian'],
            ['Nintendo 64', 'The Legend of Zelda: Ocarina of Time'],
        ]);
        expect(both[0].rows.some(r => /9\.3\.3/.test(r.version))).toBe(true);
        expect(both[1].rows.some(r => /9\.3\.3/.test(r.version))).toBe(false);
    });

    it('SITE-10: a port whose plugin also reads the disc is under the disc’s own console', () => {
        const both = entries.filter(e => e.gameId === 'twilight-princess');
        expect(both.map(e => [e.system, e.title, e.runsIn])).toEqual([
            ['PC', 'Dusklight', 'Dusklight'],
            ['GameCube', 'Twilight Princess', 'RetroArch'],
        ]);
        expect(both[1].rows.map(r => [r.version, r.system])).toEqual([
            ['US disc', 'Linux'],
            ['Any', 'Windows'],
        ]);
        expect(words(pageOf(both[0]).querySelector('#game-title')?.nextElementSibling)).toBe(
            'The PC version of Twilight Princess',
        );
    });

    it('SITE-10: the most stars come first, and every game has an address of its own', () => {
        for (const s of systems) {
            const stars = s.entries.map(e => e.stars);
            expect(stars).toEqual([...stars].sort((a, b) => b - a));
        }
        const slugs = entries.map(e => e.slug);
        expect(new Set(slugs).size).toBe(slugs.length);
        for (const s of slugs) expect(s).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
        expect(rows.flatMap(r => r.games.map(g => g.href)).sort()).toEqual(
            entries.map(gamePath).sort(),
        );
        for (const g of rows.flatMap(r => r.games))
            expect(g.stars).toMatch(/^(0|[1-5]|[0-4]\.5) out of 5 stars$/);
    });

    it('SITE-10: the stars drawn are the stars said, none of them for a game with none', () => {
        const css = fs.readFileSync(path.join(ROOT, 'tools/site/browser/site.css'), 'utf8');
        const widthOf = (halves: number) =>
            new RegExp(`^\\.s${halves * 5} \\{\\s*width: (\\d+)%?;`, 'm').exec(css)?.[1];
        /* five stars have no rule of their own: the whole row */
        for (let halves = 0; halves < 10; halves++)
            expect(widthOf(halves), `${halves / 2} stars`).toBe(String(halves * 10));
    });

    it('SITE-10: a game bought on Steam is a PC game, with its own shop page to get it from', () => {
        for (const [gameId, app] of [
            ['hollow-knight', '367520'],
            ['blasphemous', '774361'],
        ]) {
            const [e, ...rest] = siteGames(made({ gameId }, gameId), READS).entries;
            expect(rest).toEqual([]);
            expect([e.system, e.runsIn]).toEqual(['PC', 'Steam']);
            expect(e.links.map(l => l[1])).toEqual([`https://store.steampowered.com/app/${app}/`]);
        }
    });

    it('SITE-10: five stars need every feature and a playthrough, by the sdk’s rule', () => {
        const yes = FEATURE_LIST.map(f => f.id);
        const all = { yes, partial: {}, no: [], na: [] };
        const starsOf = (over: Partial<SupportGame>) =>
            siteGames(made(over), READS).entries[0].stars;
        expect(starsOf({ features: all })).toBe(4.5);
        expect(starsOf({ features: all, playthrough: 'Played to the end' })).toBe(5);
        expect(
            starsOf({ features: { ...all, yes: yes.slice(0, 20), no: yes.slice(20) } }),
        ).toBeLessThan(3);
    });

    it('SITE-10: a plugin whose system nobody wrote down stops the build', () => {
        expect(() => siteGames(made({}, 'a-new-console'), READS)).toThrow(/does not say/);
    });
});

describe('what the site says of Windows', () => {
    it('SITE-11: PlayStation games are named only while the app reads emulators there', () => {
        expect(windowsReads(support, READS)).toMatch(/^PlayStation games, /);
        expect(windowsReads(support, NOT_YET)).not.toMatch(/PlayStation/);
        const cell = (app: typeof READS) =>
            words(
                [...parse(renderSitePage(support, app)).querySelectorAll('#works tr')].find(r =>
                    /^Windows ?Windows 10/.test(words(r)),
                ),
            );
        expect(cell(READS)).toContain('PlayStation games');
        expect(cell(NOT_YET)).not.toMatch(/PlayStation/);
        const windows = (app: typeof READS, system: string) =>
            new Set(
                siteGames(support, app)
                    .entries.filter(e => e.system === system)
                    .map(e => e.windows),
            );
        expect(windows(READS, 'PlayStation')).toEqual(new Set(['In testing']));
        expect(windows(NOT_YET, 'PlayStation')).toEqual(new Set(['Missing']));
        /* every other console's emulator is read on Linux only, whatever the app answers */
        expect(windows(READS, 'Nintendo 64')).toEqual(new Set(['Missing']));
        const answer = (app: typeof READS) =>
            words(parse(renderFaqPage(support, app)).getElementById('on-windows'));
        expect(answer(READS)).toMatch(/PlayStation games, in RetroArch or DuckStation/);
        expect(answer(READS)).toMatch(/only tried Castlevania: Symphony of the Night/);
        expect(answer(NOT_YET)).not.toMatch(/PlayStation|RetroArch/);
    });

    it('SITE-11: the PC games it names are those on the core’s list of Windows programs, each version', () => {
        const said = windowsPcGames(support);
        expect(said.length).toBeGreaterThan(0);
        expect(new Set(said.map(g => g.gameId))).toEqual(
            new Set(WINDOWS_PROGRAMS.map(p => p.gameId)),
        );
        const listed = new Map(
            support.plugins.flatMap(p => p.games.map(g => [g.gameId, g.builds] as const)),
        );
        for (const g of said) {
            const ids = (listed.get(g.gameId) ?? [])
                .filter(b => /Windows/.test(b.label))
                .map(b => b.id);
            expect(
                WINDOWS_PROGRAMS.filter(p => p.gameId === g.gameId)
                    .map(p => p.buildId)
                    .sort(),
            ).toEqual(ids.sort());
            expect(g.versions).toHaveLength(ids.length);
        }
    });

    it('SITE-11: a Windows build nobody has run is shown untested, and Windows as missing', () => {
        const listed = WINDOWS_PROGRAMS[0].buildId;
        const game = (verification: string) =>
            made({
                gameId: 'twilight-princess',
                builds: [
                    { id: 'a', label: 'Dusklight 2.0.4, Linux', verification: 'live_route' },
                    { id: listed, label: 'Dusklight 2.0.4, Windows (not run)', verification },
                ],
            });
        const [e] = siteGames(game('unit_only'), READS).entries;
        expect(e.rows.map(r => [r.version, r.system, r.tested])).toEqual([
            ['Dusklight 2.0.4', 'Linux', 'AI tested'],
            ['Dusklight 2.0.4', 'Windows', 'Untested'],
        ]);
        expect(e.windows).toBe('Missing');
        expect(windowsPcGames(game('unit_only'))).toEqual([]);
        /* on the list isn't checked: a build seen only in the game's own demo gets no Windows mark */
        expect(siteGames(game('attract_only'), READS).entries[0].windows).toBe('Missing');
        expect(windowsPcGames(game('attract_only'))).toEqual([]);
        /* the control: the same build, once it was run */
        expect(siteGames(game('live_route'), READS).entries[0].windows).toBe('In testing');
        expect(windowsPcGames(game('live_route'))[0].versions).toEqual(['2.0.4']);
    });

    it('SITE-11: words a list as people do', () => {
        expect([['a'], ['a', 'b'], ['a', 'b', 'c']].map(inWords)).toEqual([
            'a',
            'a and b',
            'a, b and c',
        ]);
    });
});

describe('where each game is read (#1313)', () => {
    const doc = parse(renderSitePage(support, READS));
    const linkOf = (e: GameEntry) => doc.querySelector(`.sys a[data-game="${e.slug}"]`);
    const listSays = (e: GameEntry) =>
        linkOf(e)?.querySelector('small[role="img"]')?.getAttribute('aria-label');
    const iconsOf = (e: GameEntry) => linkOf(e)?.querySelectorAll('small svg.os').length;
    const chipsOf = (e: GameEntry) =>
        [...pageOf(e).querySelectorAll('.chips > span')].slice(0, 2).map(c => words(c));
    const listedPrograms = new Set(WINDOWS_PROGRAMS.map(p => p.gameId));
    /* the program files of each PC game, by the manifests the core keeps: read here, not through the page's code */
    const programs = new Map(
        Object.values(KNOWN.plugins).flatMap(p =>
            p.manifest.games.map(
                g =>
                    [
                        g.id,
                        g.builds.filter(b => 'kind' in b && b.kind === 'program').map(b => b.name),
                    ] as const,
            ),
        ),
    );

    it('SITE-48: no game says a system it can’t be read on, and every one says its own', () => {
        for (const e of entries) {
            const onWindows =
                e.system === 'PC' ? listedPrograms.has(e.gameId) : e.system === 'PlayStation';
            const files = programs.get(e.gameId) ?? [];
            const proton = e.system === 'PC' && files.every(f => /\.exe$/i.test(f));
            const linux = proton ? 'Linux, through Proton' : 'Linux';
            expect(listSays(e), e.title).toBe(onWindows ? `Windows and ${linux}` : linux);
            expect(iconsOf(e), e.title).toBe(onWindows ? 2 : 1);
            expect(words(linkOf(e)?.querySelector('small')), e.title).toBe('');
            expect(chipsOf(e), e.title).toEqual([
                proton ? 'Linux through Proton' : 'Linux',
                onWindows ? 'Windows in testing' : 'Windows missing',
            ]);
        }
        const pc = entries.filter(e => e.system === 'PC');
        expect(pc.filter(e => !programs.get(e.gameId)?.length).map(e => e.title)).toEqual([]);
        /* each of the three is said of something, so none passes on nothing */
        expect(new Set(entries.map(listSays))).toEqual(
            new Set(['Windows and Linux', 'Linux', 'Linux, through Proton']),
        );
    });

    it('SITE-48: every build of a PC game is one the manifests name, so none is guessed', () => {
        const known = new Set(
            Object.values(KNOWN.plugins).flatMap(p =>
                p.manifest.games.flatMap(g => g.builds.map(b => b.id)),
            ),
        );
        const pc = new Set(entries.filter(e => e.system === 'PC').map(e => e.gameId));
        const unknown = support.plugins
            .flatMap(p => p.games)
            .filter(g => pc.has(g.gameId))
            .flatMap(g =>
                g.builds.filter(b => !known.has(b.id)).map(b => `${g.gameId}: ${b.label}`),
            );
        expect(unknown).toEqual([]);
    });

    it('SITE-48: the console it names for Windows is the one the install guide names', () => {
        const guide = fs.readFileSync(path.join(ROOT, 'docs/install-windows.md'), 'utf8');
        const consoles = new Set(entries.filter(e => e.emulator).map(e => e.system));
        const said = [...consoles].filter(c =>
            entries.some(e => e.system === c && e.windows !== 'Missing'),
        );
        expect(said).toEqual(['PlayStation']);
        expect(guide).toMatch(/^Mabel reads PlayStation games in RetroArch or DuckStation/m);
    });

    it('SITE-49: a button for all, Windows and Linux, each game marked with what reads it', () => {
        for (const app of [READS, NOT_YET]) {
            const page = parse(renderSitePage(support, app));
            const pick = page.querySelector('.pick');
            const buttons = [...page.querySelectorAll('.pick button')];
            expect(buttons.map(b => [words(b), b.getAttribute('data-system')])).toEqual([
                ['All', ''],
                ['Windows', 'windows'],
                ['Linux', 'linux'],
            ]);
            expect(buttons.map(b => b.getAttribute('aria-pressed'))).toEqual([
                'true',
                'false',
                'false',
            ]);
            /* a script makes them work: without one there is no control to see */
            expect(pick?.hasAttribute('hidden')).toBe(true);
            const markedFor = (system: string) =>
                [...page.querySelectorAll('.sys li')]
                    .filter(li => li.getAttribute('data-on')?.split(' ').includes(system))
                    .map(li => li.querySelector('a')?.getAttribute('data-game'));
            const onWindows = new Set([
                ...WINDOWS_PROGRAMS.map(p => p.gameId),
                ...(app.readsEmulators
                    ? support.plugins
                          .filter(p => p.id === 'ps1')
                          .flatMap(p => p.games.map(g => g.gameId))
                    : []),
            ]);
            expect(markedFor('windows')).toHaveLength(onWindows.size);
            expect(markedFor('linux')).toHaveLength(page.querySelectorAll('.sys li').length);
        }
    });
});

describe("a game's page", () => {
    it('SITE-24: every build of every game is in its table, in the player’s words', () => {
        const WORD: Record<string, string> = {
            live_played: 'Human tested',
            live_route: 'AI tested',
            tas_verified: 'AI tested, in part',
            shared_save: 'AI tested, in part',
            attract_only: 'AI tested, in part',
            unit_only: 'Untested',
        };
        const builds = new Map(
            support.plugins.flatMap(p => p.games.map(g => [g.gameId, g.builds] as const)),
        );
        for (const [gameId, list] of builds) {
            const mine = entries.filter(e => e.gameId === gameId);
            const tested = mine
                .flatMap(e => [...pageOf(e).querySelectorAll('.vm tbody tr')])
                .filter(r => words(r.querySelector('td')) !== 'Any')
                .map(r => words(r.querySelector('td:last-child')));
            expect(tested.sort(), gameId).toEqual(list.map(b => WORD[b.verification]).sort());
        }
    });

    it('SITE-24: a game no build of which was run says "Untested", never "Verified"', () => {
        const button = (verification: string) =>
            words(
                pageOf(
                    siteGames(made({ builds: [{ id: 'a', label: 'US ROM', verification }] }), READS)
                        .entries[0],
                ).querySelector('.ver summary'),
            );
        expect(button('unit_only')).toBe('Untested');
        for (const v of ['attract_only', 'shared_save', 'tas_verified'])
            expect(button(v)).toBe('Verified in part');
        expect(button('live_route')).toBe('Verified on some of them');
    });

    it('SITE-24: "Human tested" only where a record says a person played it', () => {
        const played = new Set(
            support.plugins
                .flatMap(p => p.games)
                .filter(g => g.builds.some(b => b.verification === 'live_played'))
                .map(g => g.gameId),
        );
        const said = entries.filter(e =>
            /Human tested/.test(words(pageOf(e).querySelector('article'))),
        );
        expect(said.length).toBeGreaterThan(0);
        expect(said.filter(e => !played.has(e.gameId)).map(e => e.title)).toEqual([]);
        expect(entries.some(e => e.played)).toBe(true);
        expect(entries.some(e => !e.played)).toBe(true);
    });

    it('SITE-24: leaves out what a game doesn’t have, gives a "partly" its reason, and says "not yet"', () => {
        const [yes, partial, no, na] = FEATURE_LIST.filter(f => f.group === 'items');
        const [e] = siteGames(
            made({
                features: {
                    yes: [yes.id],
                    partial: { [partial.id]: 'Only the relics' },
                    no: [no.id],
                    na: [na.id],
                },
            }),
            READS,
        ).entries;
        const page = pageOf(e);
        const items = page.querySelector('.grp[data-name="Items"]');
        expect(items?.hasAttribute('open')).toBe(true);
        expect(words(items?.querySelector('.n'))).toBe('1 of 3');
        expect([...(items?.querySelectorAll('.sub > ul > li') ?? [])].map(li => words(li))).toEqual(
            [yes.label, `${partial.label} partlyOnly the relics.`, `${no.label} not yet`],
        );
        expect(words(items?.querySelector('details p'))).toBe('Only the relics.');
        expect(words(page.body)).not.toContain(na.label);
        /* a group with nothing in it isn't drawn */
        expect(page.querySelector('.grp[data-name="Chat"]')).toBeNull();
    });

    it('SITE-64: a "no" keeps its note in the page’s data, and one with none has none', () => {
        const [withNote, bare] = FEATURE_LIST.filter(def => def.group === 'items');
        const [entry] = siteGames(
            made({
                features: {
                    yes: [],
                    partial: {},
                    no: [withNote.id, bare.id],
                    noNotes: { [withNote.id]: 'Only on the disc build' },
                    na: [],
                },
            }),
            READS,
        ).entries;
        const listed = entry.groups.flatMap(group => group.entries);
        expect(listed.find(item => item.id === withNote.id)).toMatchObject({
            state: 'no',
            note: 'Only on the disc build',
        });
        expect(listed.find(item => item.id === bare.id)).not.toHaveProperty('note');
    });

    it('SITE-24: a line under the title only where the title doesn’t say which game it is', () => {
        const under = (slug: string) =>
            words(pageOf(entry(slug)).querySelector('#game-title')?.nextElementSibling);
        expect(under('2-ship-2-harkinian')).toMatch(
            /^The PC version of The Legend of Zelda: Majora.s Mask$/,
        );
        for (const e of entries.filter(x => x.title === x.gameTitle)) {
            const next = pageOf(e).querySelector('#game-title')?.nextElementSibling;
            expect(next?.className, e.title).toBe('chips');
        }
    });

    it('SITE-31: Notes are the last thing on a game’s page, and a game with none has no section', () => {
        for (const e of entries) {
            const page = pageOf(e);
            const notes = page.querySelector('.notes');
            expect(notes !== null, e.title).toBe(notesOf(e).length > 0);
            if (notes) expect(page.querySelector('article')?.lastElementChild).toBe(notes);
        }
        const bare = siteGames(made({}), READS).entries[0];
        expect(notesOf(bare)).toEqual([]);
        expect(pageOf(bare).querySelector('.notes')).toBeNull();
        /* any game can have them, not only a port */
        const [other] = siteGames(made({ gameId: 'chrono-trigger' }, 'ps1'), READS).entries;
        expect(words(pageOf(other).querySelector('.notes h2'))).toBe('Notes');
    });

    it('SITE-31: a game an old Dolphin core can freeze says to update it first', () => {
        const [pikmin] = siteGames(made({ gameId: 'pikmin' }, 'gamecube'), READS).entries;
        const [zelda] = entries.filter(
            e => e.gameId === 'twilight-princess' && e.system === 'GameCube',
        );
        for (const e of [pikmin, zelda])
            expect(words(pageOf(e).querySelector('.notes')), e.title).toMatch(
                /RetroArch.s Dolphin core *Update it first\. One from before 23 October 2026 can freeze/,
            );
        /* never seen there */
        const [second] = siteGames(made({ gameId: 'pikmin-2' }, 'gamecube'), READS).entries;
        expect(notesOf(second)).toEqual([]);
    });

    it('SITE-31: a port’s notes say how its own features do, Randomizer first', () => {
        for (const slug of ['ship-of-harkinian', '2-ship-2-harkinian']) {
            const page = pageOf(entry(slug));
            const terms = [...page.querySelectorAll('.notes dt')].map(t => words(t));
            expect(terms.slice(0, 3)).toEqual(['Randomizer', 'Versions', 'Texture packs']);
            expect(terms.includes('Master Quest')).toBe(slug === 'ship-of-harkinian');
            expect(words(page.querySelector('.notes dd'))).toMatch(/^Not supported\./);
            /* every version the record has, and the Windows ones by name */
            const versions = words(page.querySelectorAll('.notes dd')[1]);
            for (const r of entry(slug).rows.filter(x => /\d/.test(x.version)))
                expect(versions).toContain(/\d+(\.\d+)+/.exec(r.version)?.[0]);
        }
        const cartridge = pageOf(entry('the-legend-of-zelda-ocarina-of-time'));
        expect(words(cartridge.querySelector('.notes'))).toMatch(/enemies have no health bar/);
    });
});

describe("a game's pictures", () => {
    const picture = (src: string) => ({ src, alt: `about ${src}` });
    const pictures = {
        credit: 'Pictures: somebody',
        game: picture('g.png'),
        map: { tablet: picture('m-t.png'), phone: picture('m-p.png') },
        manual: { tablet: picture('r-t.png'), phone: picture('r-p.png') },
    };

    it('SITE-26: a view with no picture has no page, and a game with none has no gallery', () => {
        expect(galleryPages(pictures).map(p => p.name)).toEqual(['', 'Map', 'Manual']);
        expect(galleryPages(undefined)).toEqual([]);
        const e = entry('doom');
        const bare = pageOf(e);
        expect(bare.querySelector('.gal, .credit, img[src*="shots/"]')).toBeNull();
        const page = parse(renderGamePage(e, pictures));
        expect(page.querySelectorAll('.pg')).toHaveLength(3);
        expect(words(page.querySelector('.credit'))).toBe('Pictures: somebody');
        /* the first shows the game with the app on both devices beside it */
        const first = page.querySelectorAll('.pg')[0];
        expect([...first.querySelectorAll('img')].map(i => i.getAttribute('src'))).toEqual([
            '../../g.png',
            '../../m-t.png',
            '../../r-p.png',
        ]);
        /* SITE-42: asked for as the page opens; SITE-43: a view with both is told from one with a tablet alone */
        expect(page.querySelector('.gal img[loading]')).toBeNull();
        expect([...page.querySelectorAll('.pg .scene')].map(s => s.matches('.pair'))).toEqual([
            false,
            true,
            true,
        ]);
        /* a view with one device only draws that one */
        const one = { credit: 'c', map: { tablet: picture('m-t.png') } };
        expect(renderGamePage(e, one)).not.toContain(' pair"');
        const alone = parse(renderGamePage(e, one));
        expect(alone.querySelectorAll('.dev')).toHaveLength(1);
        expect(alone.querySelector('.mon')).toBeNull();
    });

    it('SITE-26: a folder’s own list gives a game its pictures, each with its words and credit', () => {
        const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'site-pictures-'));
        const list = (json: unknown) =>
            fs.writeFileSync(path.join(folder, 'pictures.json'), JSON.stringify(json));
        const only = { credit: 'c', map: { tablet: { file: 'a.webp', alt: 'A map' } } };
        list({ 'made-up': only });
        fs.writeFileSync(path.join(folder, 'a.webp'), '');
        const read = readPictures(folder);
        expect(read['made-up'].map?.tablet).toEqual({ src: 'pictures/a.webp', alt: 'A map' });
        expect(read['made-up'].game).toBeUndefined();
        expect(Object.keys(read)).toContain('doom');
        list({ 'made-up': { map: { tablet: { file: 'a.webp', alt: 'A map' } } } });
        expect(() => readPictures(folder)).toThrow(/no credit/);
        list({ 'made-up': { credit: 'c', game: { file: '../a.webp', alt: 'A game' } } });
        expect(() => readPictures(folder)).toThrow(/needs a file name/);
        list({ 'made-up': { credit: 'c', game: { file: 'a.webp' } } });
        expect(() => readPictures(folder)).toThrow(/alt text/);
        fs.rmSync(folder, { recursive: true });
    });

    it('SITE-26: a listed picture the folder lacks is left out, and a game with none of its own has no gallery', () => {
        const said = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'site-pictures-'));
        const one = (file: string) => ({ file, alt: 'Words' });
        fs.writeFileSync(path.join(folder, 'there.webp'), '');
        fs.writeFileSync(
            path.join(folder, 'pictures.json'),
            JSON.stringify({
                some: {
                    credit: 'c',
                    game: one('gone.webp'),
                    map: { tablet: one('gone.webp'), phone: one('there.webp') },
                    items: { tablet: one('gone.webp') },
                },
                none: { credit: 'c', game: one('gone.webp') },
            }),
        );
        const read = readPictures(folder);
        expect(galleryPages(read.some)).toEqual([
            { name: 'Map', scene: { phone: { src: 'pictures/there.webp', alt: 'Words' } } },
        ]);
        expect(Object.keys(read)).not.toContain('none');
        expect(said).toHaveBeenCalledWith(`left out of the site: ${folder} has no gone.webp`);
        said.mockRestore();
        fs.rmSync(folder, { recursive: true });
    });

    it('SITE-26: the only pictures of a game in the repository are Freedoom’s', () => {
        expect(Object.keys(readPictures(null))).toEqual(['doom']);
        const files = execFileSync(
            'git',
            ['ls-files', '--cached', '--others', '--exclude-standard', 'tools/site'],
            { cwd: ROOT, encoding: 'utf8' },
        );
        const media = files
            .split('\n')
            .filter(f => /\.(png|jpe?g|webp|gif|avif|mp4|webm)$/.test(f));
        expect(media).toEqual([
            'tools/site/assets/both.jpg',
            'tools/site/assets/both.mp4',
            'tools/site/assets/game.jpg',
            'tools/site/assets/map.jpg',
        ]);
    });
});

describe('the Proton and Windows marks are the release’s own', () => {
    /* one PC game whose only program is a Windows one, as a plugin's release brought it */
    const listed = WINDOWS_PROGRAMS[0].buildId;
    const withList = (id: string, windowsBuilds?: string[]): SupportData => ({
        release: 'v2.6.0',
        plugins: [
            {
                id: 'blasphemous',
                repo: 'someone/blasphemous',
                version: '1.0.0',
                programs: [{ id, name: 'Game.exe', kind: 'program' }],
                games: [
                    {
                        gameId: 'blasphemous',
                        title: 'Blasphemous',
                        source: 'record',
                        path: 'x',
                        builds: [{ id, label: 'Steam, Windows', verification: 'unit_only' }],
                        features: { yes: [], partial: {}, no: [], na: [] },
                    },
                ],
            },
        ],
        ...(windowsBuilds ? { windowsBuilds } : {}),
    });
    const protonOf = (s: SupportData) =>
        siteGames(s, { readsEmulators: false }).entries.map(e => e.proton);

    it('SITE-61: the release’s list says it, whatever main’s list names', () => {
        /* main's list names `listed`; the release's didn't: Proton runs it there */
        expect(protonOf(withList(listed))).toEqual([false]);
        expect(protonOf(withList(listed, []))).toEqual([true]);
        /* main's list doesn't name it; the release's did */
        expect(protonOf(withList('not-on-main'))).toEqual([true]);
        expect(protonOf(withList('not-on-main', ['not-on-main']))).toEqual([false]);
    });

    it('SITE-62: the Windows mark and the PC games Windows reads follow the release’s list too', () => {
        const windowsOf = (s: SupportData) =>
            siteGames(s, { readsEmulators: false }).entries.map(e => e.windows);
        const checked = (id: string, windowsBuilds?: string[]) => {
            const s = withList(id, windowsBuilds);
            Object.assign(s.plugins[0].games[0].builds[0], {
                verification: 'live_route',
                label: 'Blasphemous 1.0.0, Windows',
            });
            return s;
        };
        /* main's list names `listed`; the release's didn't */
        expect(windowsOf(checked(listed))).toEqual(['In testing']);
        expect(windowsOf(checked(listed, []))).toEqual(['Missing']);
        expect(windowsPcGames(checked(listed, [])).length).toBe(0);
        /* main's list doesn't name it; the release's did */
        expect(windowsOf(checked('not-on-main'))).toEqual(['Missing']);
        expect(windowsOf(checked('not-on-main', ['not-on-main']))).toEqual(['In testing']);
        expect(windowsPcGames(checked('not-on-main', ['not-on-main'])).length).toBe(1);
    });

    /* the same game, its program named only by the plugins' list the core ships, not by its plugin's own release */
    const byManifest = (id: string, manifestBuilds?: SupportData['manifestBuilds']) => {
        const data = withList(id, []);
        const [plugin] = data.plugins;
        delete plugin?.programs;
        return { ...data, ...(manifestBuilds ? { manifestBuilds } : {}) };
    };
    /* a program main's list names that Proton runs: found by asking the marks, not by its name */
    const onMain = KNOWN.plugins
        .flatMap(plugin =>
            plugin.manifest.games.flatMap(game =>
                (game.builds ?? []).filter(build => build.kind === 'program'),
            ),
        )
        .find(build => protonOf(byManifest(build.id))[0] === true);

    it('SITE-63: the release’s plugins’ list names the program, whatever main’s list names', () => {
        const id = onMain?.id ?? '';
        /* main's list names a Windows program; the release's list didn't have it: no program, no mark */
        expect(onMain).toBeDefined();
        expect(protonOf(byManifest(id))).toEqual([true]);
        expect(protonOf(byManifest(id, []))).toEqual([false]);
        /* the release's list names one that main's doesn't */
        const only = [{ id: 'only-in-release', name: 'Game.exe', kind: 'program' }];
        expect(protonOf(byManifest('only-in-release'))).toEqual([false]);
        expect(protonOf(byManifest('only-in-release', only))).toEqual([true]);
    });
});
