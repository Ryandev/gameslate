import { describe, expect, it, vi } from 'vitest';
import { consentState, pausedEntry, prompt } from '../testing/consent.js';
import { questionData, questionGame, questionPlugin } from '../testing/buildQuestion.js';
import { pressBuild, questionFor } from './buildQuestionRules.js';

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
        };
    };

    it('FIRSTRUN-10: allows the files shown, turns map building on, then starts the build, in that order', async () => {
        const a = api();
        await pressBuild(a, facts());
        expect(a.order).toEqual(['grants', 'switch', 'start']);
        expect(a.acceptFiles).toHaveBeenCalledWith('soh', [
            { folder: '~/Games/oot', pattern: '*.o2r' },
        ]);
        expect(a.startJob).toHaveBeenCalledWith('oot', '~/Games/oot');
    });

    it('FIRSTRUN-10: steps already done are not done again', async () => {
        const done = ask({
            data: data(plugin({ files: { ...plugin().files, accepted: true } })),
            ignoreNo: true,
        });
        if (done?.kind !== 'ask') throw new Error('not asked');
        const a = api();
        await pressBuild(a, done);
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
