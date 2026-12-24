import { describe, expect, it } from 'vitest';
import type { LevelResult, MapBuilder } from './buildMap.js';
import { createLevelQueue, type Settled } from './levelQueue.js';

const OK: LevelResult = { matched: 1, built: 1, failed: [] };

/* a builder whose places are answered by the test, one at a time */
function setup(answer: (place: string) => Promise<LevelResult> = () => Promise.resolve(OK)) {
    const asked: string[] = [];
    const said: string[] = [];
    const settled: Settled[] = [];
    let opened = 0;
    const builder: MapBuilder = {
        level: place => {
            asked.push(place);
            return answer(place);
        },
        close: () => undefined,
    };
    const queue = createLevelQueue({
        open: () => {
            opened += 1;
            return Promise.resolve(builder);
        },
        job: {
            begin: () => said.push('begin'),
            end: () => said.push('end'),
            fail: m => said.push(`fail: ${m}`),
        },
        settled: s => settled.push(s),
    });
    return { queue, asked, said, settled, opened: () => opened };
}
/* a place held open until the test lets it go */
function gate() {
    const open: Array<() => void> = [];
    const answer = (_place: string) =>
        new Promise<LevelResult>(resolve => {
            open.push(() => resolve(OK));
        });
    return { answer, release: () => open.shift()?.() };
}
const tick = () => new Promise<void>(resolve => setTimeout(resolve, 0));

describe('the places the page builds, one at a time', () => {
    it('DEMO-51, DEMO-52: only a place that is asked for is built, and once; the job runs while it builds and is done when nothing waits', async () => {
        const t = setup();
        t.queue.need('e1m1');
        await t.queue.idle();
        t.queue.need('e1m1');
        await t.queue.idle();
        expect(t.asked).toEqual(['e1m1']);
        expect(t.said).toEqual(['begin', 'end', 'end']);
        expect(t.settled).toEqual([{ place: 'e1m1', outcome: 'built' }]);
        expect(t.opened()).toBe(1);
    });

    it('DEMO-52: a place asked for while another builds goes to the front of those waiting, the one building finishes, and none is built twice', async () => {
        const g = gate();
        const t = setup(g.answer);
        t.queue.need('e1m1');
        await tick();
        t.queue.need('e1m2');
        t.queue.need('e1m3');
        t.queue.need('e1m4');
        t.queue.need('e1m2');
        t.queue.need('e1m1');
        expect(t.asked).toEqual(['e1m1']);
        for (let i = 0; i < 4; i++) {
            g.release();
            await tick();
        }
        expect(t.asked).toEqual(['e1m1', 'e1m2', 'e1m4', 'e1m3']);
        await t.queue.idle();
        /* one run of the job for all of them: it ends when nothing waits */
        expect(t.said).toEqual(['begin', 'begin', 'begin', 'begin', 'end']);
    });

    it('DEMO-52: a place with no part of its own (a title screen) is no map and no failure', async () => {
        const t = setup(() => Promise.resolve({ matched: 0, built: 0, failed: [] }));
        t.queue.need('title');
        await t.queue.idle();
        expect(t.settled).toEqual([{ place: 'title', outcome: 'none' }]);
        expect(t.said).toEqual(['begin', 'end']);
    });

    it('DEMO-55: a place whose part failed says why while it is the place asked for, is not built again, and the others are built', async () => {
        const t = setup(place =>
            Promise.resolve(
                place === 'e1m9'
                    ? { matched: 1, built: 0, failed: [{ id: 'e1m9', error: 'bad' }] }
                    : OK,
            ),
        );
        t.queue.need('e1m9');
        await t.queue.idle();
        expect(t.said).toEqual(['begin', 'fail: e1m9: bad']);
        expect(t.settled).toEqual([
            { place: 'e1m9', outcome: 'failed', message: 'e1m9: bad', stopped: false },
        ]);
        t.queue.need('e1m1');
        await t.queue.idle();
        t.queue.need('e1m9');
        await t.queue.idle();
        expect(t.asked).toEqual(['e1m9', 'e1m1']);
        expect(t.said).toEqual(['begin', 'fail: e1m9: bad', 'begin', 'end', 'fail: e1m9: bad']);
    });

    it('DEMO-55: a Worker that stops fails the place being built and each later one with why, marked stopped', async () => {
        const t = setup(() => Promise.reject(new Error('the map took longer than 180 s')));
        t.queue.need('e1m1');
        await t.queue.idle();
        t.queue.need('e1m2');
        await t.queue.idle();
        expect(t.settled.map(s => s.outcome === 'failed' && s.stopped)).toEqual([true, true]);
        expect(t.said.at(-1)).toBe('fail: the map took longer than 180 s');
    });

    it('DEMO-55: a Worker that cannot open fails the places asked for with why and is opened once', async () => {
        const said: string[] = [];
        let opens = 0;
        const queue = createLevelQueue({
            open: () => {
                opens += 1;
                return Promise.reject(new Error('no WAD'));
            },
            job: { begin: () => undefined, end: () => undefined, fail: m => said.push(m) },
            settled: () => undefined,
        });
        queue.need('a');
        await queue.idle();
        queue.need('b');
        await queue.idle();
        expect(said).toEqual(['no WAD', 'no WAD']);
        expect(opens).toBe(1);
    });
});
