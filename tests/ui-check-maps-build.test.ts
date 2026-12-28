import { describe, expect, it, vi } from 'vitest';
import { checkGamePageMaps } from '../tools/ui-check-maps-build.mjs';

/* SETTINGS-45, SETTINGS-597: the demo's check of the game's Maps block can fail. It is run in a
 * real browser only on the Thinkpad (the demo); here it reads a fake page, to hold that it says so
 * when the block never appears, when older maps carry no note, and when current maps carry one. */

interface FakeBlock {
    present: boolean;
    problems: string[];
    headline: string;
}

const fakePage = (block: FakeBlock) => {
    const shots: string[] = [];
    const page = {
        evaluate: () => Promise.resolve(),
        waitForTimeout: () => Promise.resolve(),
        screenshot: ({ path }: { path: string }) => {
            shots.push(path);
            return Promise.resolve();
        },
        locator: (sel: string) => {
            if (sel !== '.game-maps') throw new Error(`asked for ${sel}`);
            return {
                first: () => ({
                    waitFor: () =>
                        block.present ? Promise.resolve() : Promise.reject(new Error('timeout')),
                    textContent: () => Promise.resolve(block.headline),
                }),
                locator: (inner: string) => ({
                    allTextContents: () => Promise.resolve(block.problems),
                    first: () => ({
                        textContent: () =>
                            Promise.resolve(inner === '.game-maps-headline' ? block.headline : ''),
                    }),
                }),
            };
        },
    };
    return { page, shots };
};

const run = async (game: string, block: FakeBlock) => {
    const failures: string[] = [];
    const { page } = fakePage(block);
    await checkGamePageMaps(
        page,
        game,
        (_g: string, ok: boolean, what: string) => {
            if (!ok) failures.push(what);
        },
        '/tmp/none',
    );
    return failures;
};

const OLDER = '2ship2harkinian';
const note = 'Maps built with 2 Ship 0.0.1, not the installed 0.2.0: rebuild to update them.';

describe('SETTINGS-45, SETTINGS-597: the demo check of the game page’s Maps block', () => {
    it('fails, and says so, when the page shows no Maps block', async () => {
        const failures = await run(OLDER, { present: false, problems: [], headline: '' });
        expect(failures).toHaveLength(1);
        expect(failures[0]).toContain('no Maps block');
    });

    it('passes for older maps with the one note, and fails without it or with "Every map is built"', async () => {
        expect(
            await run(OLDER, { present: true, problems: [note], headline: 'Maps need rebuilding' }),
        ).toEqual([]);
        expect(
            await run(OLDER, { present: true, problems: [], headline: 'Maps need rebuilding' }),
        ).toHaveLength(1);
        expect(
            await run(OLDER, { present: true, problems: [note], headline: 'Every map is built' }),
        ).toHaveLength(1);
    });

    it('passes for maps built now with no problem, and fails when one is said', async () => {
        expect(
            await run('doom', { present: true, problems: [], headline: 'Every map is built' }),
        ).toEqual([]);
        expect(
            await run('doom', { present: true, problems: [note], headline: 'Every map is built' }),
        ).toHaveLength(1);
    });

    it('says what it met, and a full run that met nothing fails', async () => {
        /* a fresh module: what the other tests met is not counted */
        vi.resetModules();
        const fresh = await import('../tools/ui-check-maps-build.mjs');
        const logged: string[] = [];
        const spy = vi.spyOn(console, 'log').mockImplementation((line: string) => {
            logged.push(line);
        });
        const meet = (game: string, block: FakeBlock) =>
            fresh.checkGamePageMaps(fakePage(block).page, game, () => undefined, '/tmp/none');
        try {
            expect(fresh.mapsBuildUnreached(undefined)).toHaveLength(2);
            expect(fresh.mapsBuildUnreached('doom')).toEqual([]);
            await meet(OLDER, {
                present: true,
                problems: [note],
                headline: 'Maps need rebuilding',
            });
            await meet('doom', { present: true, problems: [], headline: 'Every map is built' });
            expect(fresh.mapsBuildUnreached(undefined)).toEqual([]);
        } finally {
            spy.mockRestore();
        }
        expect(logged.at(-1)).toBe(
            'ui-check-maps-build: 2 games measured, the older-maps line seen for 2ship2harkinian',
        );
    });
});
