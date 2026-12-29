import { describe, expect, it, vi } from 'vitest';
import { consentState, pausedEntry, prompt } from '../testing/consent.js';
import { questionData, questionGame, questionPlugin } from '../testing/buildQuestion.js';
import { pressBuild, questionFor, splitLines } from './buildQuestionRules.js';

/* "Build the maps for <game>?": when it is asked and what one press does (FIRSTRUN-10 to 15). */

const game = questionGame;
const plugin = questionPlugin;
const data = questionData;
const ask = (over: Partial<Parameters<typeof questionFor>[0]> = {}) =>
    questionFor({
        data: data(),
        gameId: 'oot',
        reading: true,
        consent: consentState(),
        ...over,
    });

describe('when the question is asked', () => {
    it('FIRSTRUN-10: a game being read, with files found and no maps built, is asked, with the first folder to build from', () => {
        expect(ask()).toMatchObject({ kind: 'ask', folder: '~/Games/oot' });
    });

    it('FIRSTRUN-11: never before the game is read, nor while the read question is open or answered with anything but Allow', () => {
        expect(ask({ reading: false })).toBeNull();
        const open = consentState({ prompts: [prompt({ game: { id: 'oot', name: 'x' } })] });
        expect(ask({ consent: open })).toBeNull();
        const paused = consentState({
            paused: [{ ...pausedEntry(), game: { id: 'oot', name: 'x' } }],
        });
        expect(ask({ consent: paused })).toBeNull();
        /* another game's question is not this game's */
        expect(ask({ consent: consentState({ prompts: [prompt()] }) })).not.toBeNull();
    });

    it('FIRSTRUN-14: never for a rebuild: maps built, or maps it cannot tell about, are not asked about', () => {
        const built = plugin({
            games: [
                game({
                    maps: {
                        state: 'built',
                        at: '2026-12-01T00:00:00Z',
                        code: { state: 'current' },
                    },
                }),
            ],
        });
        expect(ask({ data: data(built) })).toBeNull();
        const unknown = plugin({
            games: [game({ maps: { state: 'unknown', reason: 'x', code: null } })],
        });
        expect(ask({ data: data(unknown) })).toBeNull();
    });

    it('FIRSTRUN-10: only for a plugin that builds maps, a game not blocked, and no build already running', () => {
        const off = plugin({
            features: {
                live: { available: true, on: true },
                assets: { available: false, on: true },
            },
        });
        expect(ask({ data: data(off) })).toBeNull();
        expect(ask({ data: data(plugin({ games: [game({ blocked: true })] })) })).toBeNull();
        const running = data(plugin(), { job: { state: 'running' } as never });
        expect(ask({ data: running })).toBeNull();
    });

    it('FIRSTRUN-10: map building turned off is the player’s choice: nothing is asked, and the Map’s own button is not offered either', () => {
        const off = plugin({
            features: {
                live: { available: true, on: true },
                assets: { available: true, on: false },
            },
        });
        expect(ask({ data: data(off) })).toBeNull();
        expect(ask({ data: data(off), ignoreNo: true })).toBeNull();
    });

    it('FIRSTRUN-10: files already allowed are built by the PC as the game starts (MAP-80): nothing is flashed for it, though the Map’s own button stays', () => {
        const allowed = plugin({ files: { ...plugin().files, accepted: true } });
        expect(ask({ data: data(allowed) })).toBeNull();
        expect(ask({ data: data(allowed), ignoreNo: true })).toMatchObject({ kind: 'ask' });
    });

    it('FIRSTRUN-12: not again after Not now, as the PC says it for that game', () => {
        const said = (build: object) =>
            data(plugin({ games: [game({ build: { ...game().build, ...build } as never })] }));
        expect(ask({ data: said({ declined: true }) })).toBeNull();
        expect(ask({ data: said({ declined: false }) })).not.toBeNull();
        /* the Map's own button is there for it */
        expect(ask({ data: said({ declined: true }), ignoreNo: true })).toMatchObject({
            kind: 'ask',
        });
    });

    it('FIRSTRUN-12, MAP-81: not after a cancelled or failed build either, and the Map’s own button stays', () => {
        for (const ended of ['cancelled', 'failed'] as const) {
            const gone = data(plugin({ games: [game({ build: { ...game().build!, ended } })] }));
            expect(ask({ data: gone })).toBeNull();
            expect(ask({ data: gone, ignoreNo: true })).toMatchObject({ kind: 'ask' });
        }
    });

    it('FIRSTRUN-14: only from the folder the PC names, never a guess: none means nothing is asked', () => {
        const noFolder = plugin({
            games: [
                game({ build: { folder: null, missing: false, declined: false, ended: null } }),
            ],
        });
        expect(ask({ data: data(noFolder) })).toBeNull();
        const named = plugin({
            games: [
                game({
                    sources: [{ label: 'x', folder: '~/other', blocked: false }],
                    build: { folder: '~/Games/oot', missing: false, declined: false, ended: null },
                }),
            ],
        });
        expect(ask({ data: data(named) })).toMatchObject({ folder: '~/Games/oot' });
    });

    it('FIRSTRUN-15: a game whose files the PC looked for and did not find says so, and builds nothing', () => {
        const none = plugin({
            games: [
                game({
                    sources: [],
                    build: { folder: null, missing: true, declined: false, ended: null },
                }),
            ],
        });
        expect(ask({ data: data(none) })).toMatchObject({ kind: 'not-found' });
        expect(ask({ data: data(none, { foldersError: 'unreadable' }) })).toBeNull();
        /* an empty folder, or one waiting for its own yes, is not "not found" */
        const empty = plugin({
            games: [
                game({ build: { folder: null, missing: false, declined: false, ended: null } }),
            ],
        });
        expect(ask({ data: data(empty) })).toBeNull();
    });
});

/* the folder the PC found the running game in, as `GET /api/plugins` says it (GAMEDIR-07) */
const FOUND = {
    id: 'offer-1',
    folder: '~/Apps/soh',
    lines: [{ folder: '~/Apps/soh', files: 'the .o2r file' }],
};
const withFound = (over: Partial<NonNullable<ReturnType<typeof questionGame>['build']>> = {}) =>
    plugin({
        games: [
            game({
                sources: [],
                found: FOUND,
                build: { folder: null, missing: false, declined: false, ended: null, ...over },
            }),
        ],
    });

describe("the running game's own folder (FIRSTRUN-90)", () => {
    it('FIRSTRUN-90: a folder the PC found the game in, with no other to build from, is asked, named as the PC names it', () => {
        expect(ask({ data: data(withFound()) })).toMatchObject({
            kind: 'ask',
            folder: '~/Apps/soh',
            found: { id: 'offer-1', lines: FOUND.lines },
        });
    });

    it('FIRSTRUN-90: asked even where the files are allowed, since the PC builds by itself only from folders it already offers', () => {
        const allowed = withFound();
        allowed.files = { ...allowed.files, accepted: true };
        expect(ask({ data: data(allowed) })).toMatchObject({ kind: 'ask', found: FOUND });
    });

    it('FIRSTRUN-90: a folder to build from that the PC already names is asked about as before, never twice', () => {
        const both = plugin({
            games: [game({ found: FOUND })],
        });
        const asked = ask({ data: data(both) });
        expect(asked).toMatchObject({ kind: 'ask', folder: '~/Games/oot' });
        expect(asked).not.toHaveProperty('found');
    });

    it('GAMEDIR-50: the found folder is the one already agreed: it is asked first, even where the files are allowed', () => {
        const agreed = plugin({
            games: [
                game({
                    sources: [
                        {
                            label: 'The ROM',
                            folder: '@agreed',
                            shown: '~/Apps/soh',
                            blocked: false,
                        },
                    ],
                    found: FOUND,
                    build: { folder: '@agreed', missing: false, declined: false, ended: null },
                }),
            ],
        });
        agreed.files = { ...agreed.files, accepted: true };
        expect(ask({ data: data(agreed) })).toMatchObject({
            kind: 'ask',
            folder: '~/Apps/soh',
            found: FOUND,
        });
    });

    it('FIRSTRUN-90: the same conditions as FIRSTRUN-10, 11, 12, 14 hold: Not now, a failed build, built maps, map building off, a read question open', () => {
        expect(ask({ data: data(withFound({ declined: true })) })).toBeNull();
        expect(ask({ data: data(withFound({ ended: 'failed' })) })).toBeNull();
        expect(ask({ data: data(withFound({ declined: true })), ignoreNo: true })).toMatchObject({
            kind: 'ask',
        });
        const built = withFound();
        built.games = built.games.map(g => ({
            ...g,
            maps: { state: 'built', at: '2026-12-01T00:00:00Z', code: { state: 'current' } },
        }));
        expect(ask({ data: data(built) })).toBeNull();
        const off = withFound();
        off.features = { ...off.features, assets: { available: true, on: false } };
        expect(ask({ data: data(off) })).toBeNull();
        const open = consentState({ prompts: [prompt({ game: { id: 'oot', name: 'x' } })] });
        expect(ask({ data: data(withFound()), consent: open })).toBeNull();
        expect(ask({ data: data(withFound()), reading: false })).toBeNull();
    });

    it('FIRSTRUN-15, FIRSTRUN-90: a folder waiting for its own yes is not "not found"', () => {
        const waiting = withFound();
        const [only] = waiting.games;
        if (!only) throw new Error('a game');
        only.build = { folder: null, missing: true, declined: false, ended: null };
        expect(ask({ data: data(waiting) })).toMatchObject({ kind: 'ask', found: FOUND });
    });
});

describe('the lines the question draws (FIRSTRUN-93)', () => {
    const lines = [
        { folder: '~/Games/oot', files: 'the .o2r file' },
        { folder: '~/Games/mm', files: 'the .o2r file' },
        { folder: '~/Downloads', files: 'every .zip file' },
        { folder: '~/Apps/soh', files: 'the .o2r file' },
    ];

    it('FIRSTRUN-93: the folders on this PC come first and in full; the rest, none dropped, are the closed line', () => {
        expect(splitLines(lines, ['~/Games/mm', '~/Apps/soh'])).toEqual({
            here: [lines[0], lines[2]],
            elsewhere: [lines[1], lines[3]],
        });
    });

    it('FIRSTRUN-95: only the PC’s own marks fold a line: a PC that does not say folds none, and one that marks every folder folds all', () => {
        expect(splitLines(lines, undefined)).toEqual({ here: lines, elsewhere: [] });
        expect(splitLines(lines, [])).toEqual({ here: lines, elsewhere: [] });
        expect(
            splitLines(
                lines,
                lines.map(l => l.folder),
            ).elsewhere,
        ).toEqual(lines);
    });

    it('FIRSTRUN-95: a line of every file is never folded, even for a folder marked not here', () => {
        const broad = { folder: '~/Games/all', files: 'every file' };
        expect(splitLines([broad, lines[1] ?? broad], ['~/Games/all', '~/Games/mm'])).toEqual({
            here: [broad],
            elsewhere: [lines[1]],
        });
    });
});

describe('one press (FIRSTRUN-10)', () => {
    /* the plugin's map building off, so the press has all three steps to take */
    const facts = (): Extract<NonNullable<ReturnType<typeof ask>>, { kind: 'ask' }> => ({
        kind: 'ask',
        plugin: plugin({
            features: {
                live: { available: true, on: true },
                assets: { available: true, on: false },
            },
        }),
        game: game(),
        folder: '~/Games/oot',
    });
    const api = (
        over: Partial<Record<'acceptFiles' | 'enableMaps' | 'startJob', () => Promise<void>>> = {},
    ) => {
        const order: string[] = [];
        const step = (name: string, fail?: () => Promise<void>) =>
            vi.fn(async () => {
                order.push(name);
                await fail?.();
            });
        return {
            order,
            acceptFiles: step('grants', over.acceptFiles),
            enableMaps: step('switch', over.enableMaps),
            startJob: step('start', over.startJob),
            /* only the running game's own folder uses these two (FIRSTRUN-91) */
            answerFolder: vi.fn(async () => {}),
            listPlugins: vi.fn(() => Promise.resolve(data())),
        };
    };

    it('FIRSTRUN-10: allows the files shown, turns map building on, then starts the build, in that order', async () => {
        const a = api();
        await pressBuild(a, facts());
        expect(a.order).toEqual(['grants', 'switch', 'start']);
        /* with the game's id, so the PC clears that game's "agree again" mark (FIRSTRUN-96) */
        expect(a.acceptFiles).toHaveBeenCalledWith(
            'soh',
            [{ folder: '~/Games/oot', pattern: '*.o2r' }],
            'oot',
        );
        expect(a.startJob).toHaveBeenCalledWith('oot', '~/Games/oot');
    });

    const allowed = () => {
        const done = ask({
            data: data(plugin({ files: { ...plugin().files, accepted: true } })),
            ignoreNo: true,
        });
        if (done?.kind !== 'ask') throw new Error('not asked');
        return done;
    };

    it('FIRSTRUN-96: files shown as allowed are still agreed to with the game’s id, since Remove permissions leaves them allowed and asks again; the switch, already on, is not set again', async () => {
        const a = api();
        await pressBuild(a, allowed());
        expect(a.order).toEqual(['grants', 'start']);
        expect(a.acceptFiles).toHaveBeenCalledWith(
            'soh',
            [{ folder: '~/Games/oot', pattern: '*.o2r' }],
            'oot',
        );
    });

    it('FIRSTRUN-96: where the lines are not on the screen nothing is agreed to', async () => {
        const a = api();
        await pressBuild(a, allowed(), { linesShown: false });
        expect(a.order).toEqual(['start']);
    });

    it('FIRSTRUN-10: each step that is refused stops the press there, with the PC’s reason, and the later ones never run', async () => {
        const refuse = (why: string) => () => Promise.reject(new Error(why));
        const grants = api({ acceptFiles: refuse('files refused') });
        await expect(pressBuild(grants, facts())).rejects.toThrow('files refused');
        expect(grants.order).toEqual(['grants']);
        const sw = api({ enableMaps: refuse('switch refused') });
        await expect(pressBuild(sw, facts())).rejects.toThrow('switch refused');
        expect(sw.order).toEqual(['grants', 'switch']);
        const start = api({ startJob: refuse('another build is running') });
        await expect(pressBuild(start, facts())).rejects.toThrow(/another build is running/);
        expect(start.order).toEqual(['grants', 'switch', 'start']);
    });

    it('FIRSTRUN-10: a refused start says the files are allowed and map building is on', async () => {
        const a = api({ startJob: () => Promise.reject(new Error('no room')) });
        await expect(pressBuild(a, facts())).rejects.toThrow(
            'The files are allowed and map building is on, but the build did not start: no room',
        );
    });
});

describe("one press for the running game's own folder (FIRSTRUN-91)", () => {
    /* the question as drawn, but with map building off, so the press has every step to take */
    const asked = () => {
        const f = questionFor({
            data: data(withFound()),
            gameId: 'oot',
            reading: true,
            consent: null,
        });
        if (f?.kind !== 'ask' || f.found === undefined) throw new Error('not asked for a folder');
        const features = { ...f.plugin.features, assets: { available: true, on: false } };
        return { ...f, plugin: { ...f.plugin, features } };
    };
    /* what the PC lists once the folder is agreed: it is now a source, named by an alias */
    const listed = (shown = '~/Apps/soh') =>
        data(
            plugin({
                games: [
                    game({ sources: [{ label: 'x', folder: '@a1b2', shown, blocked: false }] }),
                ],
            }),
        );
    const api = (
        over: {
            answerFolder?: () => Promise<void>;
            listPlugins?: () => Promise<ReturnType<typeof data>>;
            acceptFiles?: () => Promise<void>;
            startJob?: () => Promise<void>;
        } = {},
    ) => {
        const order: string[] = [];
        const step = (name: string, fail?: () => Promise<void>) =>
            vi.fn(async (..._args: unknown[]): Promise<void> => {
                order.push(name);
                await fail?.();
            });
        const list = vi.fn(async () => {
            order.push('list');
            return over.listPlugins ? over.listPlugins() : listed();
        });
        return {
            order,
            answerFolder: step('folder', over.answerFolder),
            acceptFiles: step('grants', over.acceptFiles),
            enableMaps: step('switch'),
            listPlugins: list,
            startJob: step('start', over.startJob),
        };
    };

    it('FIRSTRUN-91: agrees the folder by the offer id (never a path), allows the files, turns map building on, reads the PC’s list, then builds from the folder the PC then names', async () => {
        const a = api();
        await pressBuild(a, asked());
        expect(a.order).toEqual(['folder', 'grants', 'switch', 'list', 'start']);
        expect(a.answerFolder).toHaveBeenCalledWith('oot', 'offer-1', true);
        expect(a.startJob).toHaveBeenCalledWith('oot', '@a1b2');
    });

    it('FIRSTRUN-91: a refused yes to the folder stops the press: no grants, no switch, no build', async () => {
        const a = api({
            answerFolder: () =>
                Promise.reject(new Error('that folder is no longer the one offered')),
        });
        await expect(pressBuild(a, asked())).rejects.toThrow('no longer the one offered');
        expect(a.order).toEqual(['folder']);
    });

    it('FIRSTRUN-91: a refusal after the yes says the folder is agreed, and later steps never run', async () => {
        const grants = api({ acceptFiles: () => Promise.reject(new Error('This plugin changed')) });
        await expect(pressBuild(grants, asked())).rejects.toThrow(/This plugin changed/);
        expect(grants.order).toEqual(['folder', 'grants']);
        const start = api({ startJob: () => Promise.reject(new Error('no room')) });
        await expect(pressBuild(start, asked())).rejects.toThrow(/no room/);
    });

    it('FIRSTRUN-91: a folder the PC does not list after the yes (moved, refused) starts nothing, and says so', async () => {
        const a = api({ listPlugins: () => Promise.resolve(listed('~/Elsewhere')) });
        await expect(pressBuild(a, asked())).rejects.toThrow(/agreed, but .*not offer/);
        expect(a.startJob).not.toHaveBeenCalled();
    });
});
