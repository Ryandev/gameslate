// @vitest-environment jsdom
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import KNOWN from '../packages/daemon/src/install/known-plugins.json' with { type: 'json' };
import { WINDOWS_PROGRAMS } from '../packages/daemon/src/attach/windows-programs.js';
import { BASE, LATEST, setup } from '../packages/daemon/src/testing/install-harness.js';
import { makeRelease } from '../packages/daemon/src/testing/plugin-release.js';
import { faqGroups } from '../tools/site/faq.mjs';
import { renderGamePage } from '../tools/site/game-page.mjs';
import { siteGames, windowsPcGames } from '../tools/site/games.mjs';
import { renderSitePage } from '../tools/site/page.mjs';
import { heldWithMabel } from '../packages/daemon/src/install/held-with-mabel.js';
import { guardNotNull } from '@mabelguide/sdk';
import {
    HELD_WITH_MABEL,
    UPDATES_PLUGINS_SINCE,
    needsNext,
    systemOf,
} from '../tools/site/reach.mjs';
import { READ_AGAINST, renderSohPage } from '../tools/site/soh.mjs';
import { readSupport, type SupportData, type SupportGame } from '../tools/site/support.mjs';

/* What the site says a player can't get yet (docs/specs/site.md, SITE-53): a plugin comes out without a new
 * Mabel, and the Mabel on offer brings the plugins it was built with. */
const READS = { readsEmulators: true };
const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');
const words = (el: Element | null | undefined) =>
    (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

const game = (gameId: string, over: Partial<SupportGame> = {}): SupportGame => ({
    gameId,
    title: gameId,
    source: 'record',
    path: 'plugin/x/README.md',
    builds: [{ id: 'us', label: 'US ROM', verification: 'live_route' }],
    features: { yes: ['map.outline'], partial: {}, no: ['map.rotate'], na: [] },
    ...over,
});
const plugin = (version: string, games: SupportGame[], id = 'n64') => ({
    id,
    repo: 'someone/made-up',
    version,
    minSdk: '0.63.0',
    games,
});
/* Mabel 2.6.0 with sdk 0.60.0, which brings n64 1.0.0 with one game; the newest has two */
const now = (over: Partial<SupportData> = {}): SupportData => ({
    release: 'v2.6.0',
    sdk: '0.60.0',
    brings: [plugin('1.0.0', [game('old')])],
    plugins: [plugin('1.1.0', [game('old'), game('new')])],
    ...over,
});
const needs = (support: SupportData, since?: string | null) =>
    support.plugins[0].games.map(g =>
        needsNext(support, { plugin: support.plugins[0], game: g, builds: g.builds }, since),
    );

describe('what needs the next Mabel', () => {
    it('SITE-53: a game only the plugin’s newer release has, until a Mabel brings that release', () => {
        expect(needs(now())).toEqual(['', 'all']);
        /* it ends by itself: the next release was built with it */
        const { plugins } = now();
        expect(needs(now({ release: 'v2.7.0', brings: plugins }))).toEqual(['', '']);
        /* and a plugin that release never heard of is none a player can add from it */
        expect(needs(now({ brings: [] }))).toEqual(['all', 'all']);
    });

    it('SITE-53: once Mabel updates its plugins, only one that needs a newer sdk than it has', () => {
        /* 2.6.0 doesn't, whatever main can do already */
        expect(needs(now(), '2.7.0')).toEqual(['', 'all']);
        expect(needs(now({ sdk: '0.63.0' }), '2.7.0')).toEqual(['', 'all']);
        const next = { release: 'v2.7.0' };
        expect(needs(now({ ...next, sdk: '0.63.0' }), '2.7.0')).toEqual(['', '']);
        expect(needs(now({ ...next, sdk: '0.70.0' }), '2.7.0')).toEqual(['', '']);
        expect(needs(now({ ...next, sdk: '0.62.9' }), '2.7.0')).toEqual(['', 'all']);
        expect(needs(now({ ...next, sdk: '0.70.0', brings: [] }), '2.7.0')).toEqual(['all', 'all']);
    });

    it('SITE-53: part of a game: a feature or a version the older release hasn’t got, and never less', () => {
        const only = (over: Partial<SupportGame>, had: Partial<SupportGame> = {}) =>
            needs(
                now({
                    brings: [plugin('1.0.0', [game('old', had)])],
                    plugins: [plugin('1.1.0', [game('old', over)])],
                }),
            )[0];
        const both = { yes: ['map.outline', 'map.rotate'], partial: {}, no: [], na: [] };
        const partly = { ...both, yes: ['map.outline'], partial: { 'map.rotate': 'Some' } };
        const eu = { id: 'eu', label: 'EU ROM', verification: 'live_route' };
        expect(only({})).toBe('');
        expect(only({ features: both })).toBe('some');
        expect(only({ features: partly })).toBe('some');
        expect(only({ features: both }, { features: partly })).toBe('some');
        expect(only({ features: partly }, { features: both })).toBe('');
        expect(only({ builds: [...game('x').builds, eu] })).toBe('some');
        expect(only({ builds: [eu] })).toBe('all');
    });

    it('SITE-53: the data kept here is one release’s own, so a page made from it says nothing of it', () => {
        const { entries } = siteGames(readSupport({}), READS);
        expect(entries.length).toBeGreaterThan(50);
        expect(entries.filter(e => e.needsNext)).toEqual([]);
    });

    it('SITE-53: is said in the list at that game alone, and on its page; part of one on its page', () => {
        const better = { yes: ['map.outline', 'map.rotate'], partial: {}, no: [], na: [] };
        const support = now({
            plugins: [
                plugin('1.1.0', [game('old', { features: better }), game('new')]),
                ...readSupport({}).plugins.filter(p => p.id === 'shipofharkinian'),
            ],
        });
        support.brings?.push(...support.plugins.slice(1));
        const list = parse(renderSitePage(support, READS));
        const said = [...list.querySelectorAll('.sys li')]
            .filter(li => li.querySelector('.next'))
            .map(li => [li.querySelector('a')?.dataset.game, words(li.querySelector('.next'))]);
        expect(said).toEqual([['new', 'Needs the next Mabel']]);
        const pages = Object.fromEntries(
            siteGames(support, READS).entries.map(e => [
                e.slug,
                words(parse(renderGamePage(e, undefined)).querySelector('.game > .next')),
            ]),
        );
        expect(pages).toMatchObject({
            new: 'Needs the next Mabel.',
            old: 'Some of this needs the next Mabel.',
            'ship-of-harkinian': '',
        });
        /* it is counted as supported, as the plugin does */
        expect(words(list.querySelector('#count'))).toBe('4');
    });

    it('SITE-11, SITE-53: a PC game is named as read on Windows only once the Mabel on offer brings that version, and its list has it', () => {
        const [listed] = WINDOWS_PROGRAMS;
        const label = 'Ship of Harkinian 9.3.3, Windows';
        const verification = 'live_route';
        const soh = (id: string) => game(listed.gameId, { builds: [{ id, label, verification }] });
        const named = (id: string, brings: SupportGame[]) =>
            windowsPcGames({
                release: 'v2.6.0',
                sdk: '0.60.0',
                brings: [plugin('1.0.0', brings, 'shipofharkinian')],
                plugins: [plugin('1.1.0', [soh(id)], 'shipofharkinian')],
            }).map(g => g.versions);
        expect(named(listed.buildId, [soh(listed.buildId)])).toEqual([['9.3.3']]);
        expect(named(listed.buildId, [game(listed.gameId)])).toEqual([]);
        expect(named('c'.repeat(32), [soh('c'.repeat(32))])).toEqual([]);
    });

    it('SITE-16, SITE-53: a version of Ship of Harkinian that needs the next Mabel says so', () => {
        const kept = readSupport({});
        const soh = kept.plugins.filter(p => p.id === 'shipofharkinian');
        const fresh = {
            id: 'd'.repeat(32),
            label: 'Ship of Harkinian 99.0.0, Linux',
            verification: 'live_route',
        };
        const page = (version: string) =>
            parse(
                renderSohPage({
                    ...kept,
                    sdk: '0.60.0',
                    brings: soh,
                    plugins: soh.map(p => ({
                        ...p,
                        version,
                        games: p.games.map((g, i) =>
                            i ? g : { ...g, builds: [...g.builds, fresh] },
                        ),
                    })),
                }),
            );
        const newer = [...page('99.0.0').querySelectorAll('[data-build]')].map(words);
        expect(newer.filter(l => l.includes('Needs the next'))).toEqual([
            'Ship of Harkinian 99.0.0, Linux: A live run of a route, checked against the screen. Needs the next Mabel',
        ]);
        /* SITE-20: nobody read the lists again for a release that came by itself, and the page says so */
        expect(words(page('99.0.0').querySelector('[data-read-against]'))).toBe(
            `The lists below are from version ${READ_AGAINST} of the plugin. Version 99.0.0 has come out since.`,
        );
        expect(page(READ_AGAINST).querySelector('[data-read-against]')).toBeNull();
    });

    it('SITE-68: a plugin the app keeps at Mabel’s pin on Windows needs the next Mabel there, and only there', () => {
        const [listed] = WINDOWS_PROGRAMS;
        const fresh = (system: string) => ({
            id: (system === 'Windows' ? 'e' : 'f').repeat(32),
            label: `Ship of Harkinian 99.0.0, ${system}`,
            verification: 'live_route',
        });
        const newer = game(listed.gameId, { builds: [fresh('Windows'), fresh('Linux')] });
        const support = {
            release: 'v2.7.0',
            sdk: '0.70.0',
            brings: [
                plugin('1.0.0', [game(listed.gameId)], listed.pluginId),
                plugin('1.0.0', [game(listed.gameId)], 'n64'),
            ],
            plugins: [plugin('1.1.0', [newer], listed.pluginId)],
        };
        const [entry] = support.plugins;
        const says = (builds: SupportGame['builds']) =>
            needsNext(support, { plugin: entry, game: newer, builds }, '2.7.0');
        expect(says([fresh('Windows')])).toBe('all');
        expect(says([fresh('Linux')])).toBe('');
        expect(says(newer.builds)).toBe('windows');
        /* the page: the line stands at the Windows version alone */
        const soh = readSupport({}).plugins.filter(item => item.id === 'shipofharkinian');
        const page = parse(
            renderSohPage({
                ...support,
                brings: soh,
                plugins: soh.map(item => ({
                    ...item,
                    version: '99.0.0',
                    minSdk: '0.63.0',
                    games: item.games.map((each, index) =>
                        index
                            ? each
                            : {
                                  ...each,
                                  builds: [...each.builds, fresh('Windows'), fresh('Linux')],
                              },
                    ),
                })),
            }),
        );
        const lines = [...page.querySelectorAll('[data-build]')]
            .filter(li => words(li).includes('Needs the next'))
            .map(li => li.getAttribute('data-build'));
        expect(lines).toEqual([fresh('Windows').id]);
        /* a plugin the app doesn't hold updates on Windows as everywhere */
        const free = { ...entry, id: 'n64' };
        expect(
            needsNext(
                { ...support, plugins: [free] },
                { plugin: free, game: newer, builds: [fresh('Windows')] },
                '2.7.0',
            ),
        ).toBe('');
    });

    it('SITE-68: all is said only where both halves are new: a Linux build that is new beside a Windows build already brought is some', () => {
        const [listed] = WINDOWS_PROGRAMS;
        const build = (system: string) => ({
            id: (system === 'Windows' ? 'e' : 'f').repeat(32),
            label: `Ship of Harkinian 1.0.0, ${system}`,
            verification: 'live_route',
        });
        const had = game(listed.gameId, { builds: [build('Windows')] });
        const now = game(listed.gameId, { builds: [build('Windows'), build('Linux')] });
        const support = {
            release: 'v2.6.0',
            sdk: '0.70.0',
            brings: [plugin('1.0.0', [had], listed.pluginId)],
            plugins: [plugin('1.1.0', [now], listed.pluginId)],
        };
        const [entry] = support.plugins;
        /* a Mabel that brings no plugin update by itself: the Linux build is new, the Windows one is not */
        expect(needsNext(support, { plugin: entry, game: now, builds: now.builds }, null)).toBe(
            'some',
        );
    });

    it('SITE-60: a released list whose games have no features still builds the pages', () => {
        const { features: _features, ...older } = game('old');
        const support = now({ brings: [plugin('1.0.0', [older as SupportGame])] });
        expect(() => siteGames(support, READS)).not.toThrow();
        expect(siteGames(support, READS).entries.length).toBeGreaterThan(0);
    });

    it('SITE-68: the system is read from the label’s end as the records write it; a game’s own version after it is not a Windows build', () => {
        const build = (label: string) => ({ id: 'x', label, verification: 'live_route' });
        expect(systemOf(build('Game 1.0 (Windows x64)'))).toBe('Windows');
        expect(systemOf(build('Game, Windows (not run)'))).toBe('Windows');
        /* Hollow Knight's Windows program, read on Linux through Proton */
        expect(systemOf(build('Steam, Windows 1.5.12620'))).toBe('Linux');
        expect(systemOf(build('Steam 1.5.12620'))).toBe('Linux');
    });

    it('SITE-68: a game’s page says On Windows where Windows alone waits, for a new feature and a new version', () => {
        const base = readSupport({}).plugins.find(item => item.id === 'shipofharkinian');
        guardNotNull(base, 'no Ship of Harkinian plugin');
        const [first] = base.games;
        const fresh = (system: string) => ({
            id: (system === 'Windows' ? 'e' : 'f').repeat(32),
            label: `Ship of Harkinian 99.0.0, ${system}`,
            verification: 'live_route',
        });
        const poorer = { yes: [], partial: {}, no: [], na: [] };
        const pages = (brought: SupportGame, newer: SupportGame) => {
            const support = {
                release: 'v2.7.0',
                sdk: '0.70.0',
                brings: [{ ...base, version: '0.1.0', minSdk: '0.63.0', games: [brought] }],
                plugins: [{ ...base, version: '0.2.0', minSdk: '0.63.0', games: [newer] }],
            };
            const { entries } = siteGames(support, READS);
            expect(entries.length).toBeGreaterThan(0);
            return entries
                .filter(entry => entry.gameId === first.gameId)
                .map(entry =>
                    words(parse(renderGamePage(entry, undefined)).querySelector('.game > .next')),
                );
        };
        /* a new feature, on builds both systems had */
        /* the game's cartridge entry beside it says nothing: the app updates that one by itself */
        expect(pages({ ...first, features: poorer }, first).sort()).toEqual([
            '',
            'On Windows, some of this needs the next Mabel.',
        ]);
        /* a new Windows version, beside a Linux one the app updates by itself */
        const had = { ...first, builds: [fresh('Linux')] };
        expect(pages(had, { ...first, builds: [fresh('Linux'), fresh('Windows')] })).toEqual([
            'On Windows, some of this needs the next Mabel.',
        ]);
    });

    it('SITE-68: the plugins the site holds are those the app holds on a Windows PC', () => {
        const held = heldWithMabel({ games: {} as never }, WINDOWS_PROGRAMS);
        const ids = [...new Set(WINDOWS_PROGRAMS.map(program => program.pluginId))];
        expect(ids.length).toBeGreaterThan(0);
        expect([...HELD_WITH_MABEL].sort()).toEqual(ids.sort());
        for (const id of ids) expect(held(id)).toBe(true);
        expect(held('not-listed')).toBe(false);
    });

    it('SITE-53: the FAQ counts apart what works today and what needs the next Mabel, and once none does gives one number', () => {
        const answer = (support: SupportData) => {
            const questions = faqGroups(support, READS).flatMap(g => g.questions);
            return words(parse(questions.find(q => q.id === 'games')?.a ?? '').querySelector('p'));
        };
        const three = plugin('1.1.0', [game('old'), game('new'), game('newer')]);
        expect(answer(now({ plugins: [three] }))).toMatch(
            /^1 today, and 2 more with the next Mabel, for Nintendo 64\./,
        );
        expect(answer(now({ plugins: [three], brings: [three] }))).toMatch(/^3 so far, for/);
    });

    it('SITE-56: a record’s link is shown only at an address we know, in our words', () => {
        const ours = [['Get RetroArch', 'https://www.retroarch.com/']];
        const link = (label: string, url: string) => ({ links: [{ label, url }] });
        const shown = (over: Partial<SupportGame>, had: Partial<SupportGame> = {}) =>
            siteGames(
                now({
                    brings: [plugin('1.0.0', [game('old', had)])],
                    plugins: [plugin('1.1.0', [game('old', over)])],
                }),
                READS,
            ).entries[0].links;
        expect(shown(link('Get it free', 'https://example.com/x'))).toEqual(ours);
        expect(shown(link('Get it free', 'https://www.retroarch.com/'))).toEqual(ours);
        expect(shown(link('Get it free', 'https://www.retroarch.com/@example.com'))).toEqual(ours);
        const had = link('Get the patch', 'https://example.com/patch');
        const patch = [['Get the patch', 'https://example.com/patch']];
        expect(shown(link('Free!', 'https://example.com/patch'), had)).toEqual(patch);
        /* the data kept here is a Mabel release's own */
        const kept = { release: 'v2.6.0', plugins: [plugin('1.0.0', [game('old', had)])] };
        expect(siteGames(kept, READS).entries[0].links).toEqual(patch);
    });

    it('SITE-56: what a plugin’s release says is text on every page', () => {
        const bad = '"><img src=x onerror="alert(1)"><script>alert(1)</script>';
        const hostile = game('a', {
            title: `Bad ${bad}`,
            builds: [{ id: 'us', label: bad, verification: 'live_route' }],
            features: { yes: [], partial: { 'map.outline': bad }, no: [], na: [] },
            links: [{ label: bad, url: `https://example.com/${bad}` }],
        });
        const soh = readSupport({}).plugins.filter(p => p.id === 'shipofharkinian');
        const ports = soh.map(p => ({
            ...p,
            games: p.games.map(g => ({ ...g, builds: [...g.builds, ...hostile.builds] })),
        }));
        const support = now({ plugins: [plugin('1.1.0', [hostile]), ...ports] });
        const [entry] = siteGames(support, READS).entries;
        expect(entry.slug).toMatch(/^[a-z0-9-]+$/);
        for (const html of [
            renderSitePage(support, READS),
            renderGamePage(entry, undefined),
            renderSohPage(support),
        ]) {
            const page = parse(html);
            expect(page.body.textContent).toContain('<script>alert(1)</script>');
            expect(page.querySelectorAll('[onerror], body script, img[src="x"]')).toHaveLength(0);
        }
    });

    it('SITE-53: the day Mabel updates its own plugins, the site is told from which version', async () => {
        /* the app itself is asked: a plugin of its index, and a newer release out */
        const release = makeRelease({ id: 'demo' });
        const url = `${BASE}/download/v1.0.0/demo-1.0.0.zip`;
        const sha256 = createHash('sha256').update(release.zip).digest('hex');
        const s = setup({
            known: [
                {
                    id: 'demo',
                    repo: 'o/mabel-demo',
                    version: '1.0.0',
                    url,
                    sha256,
                    manifest: release.manifest,
                },
            ],
        });
        s.routes.set(url, release.zip);
        const installer = s.make();
        await installer.installKnown('demo', sha256);
        s.latest({ version: '2.0.0' });
        await installer.checkForUpdates();
        expect(s.net.requests).toContain(url);
        const updates = s.net.requests.includes(LATEST);
        expect(
            updates,
            'set UPDATES_PLUGINS_SINCE in tools/site/reach.mjs to the version of the Mabel that brings this',
        ).toBe(UPDATES_PLUGINS_SINCE !== null);
    });
});

describe('the plugins the core pins', () => {
    it('SITE-10: each has its system written down, so the site can list it the hour it is out', () => {
        for (const p of Object.values(KNOWN.plugins)) {
            const games = p.manifest.games.map(g => game(g.id, { title: g.title }));
            const support = { release: 'main', plugins: [plugin(p.version, games, p.id)] };
            expect(siteGames(support, READS).count, p.id).toBe(games.length);
        }
    });

    it('SITE-10: two games of one address stop the build', () => {
        const twins = [game('a', { title: 'Twin' }), game('b', { title: 'Twin!' })];
        expect(() =>
            siteGames({ release: 'main', plugins: [plugin('1.0.0', twins)] }, READS),
        ).toThrow(/two games have the address games\/twin\//);
    });
});
