import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    BUDGET_BYTES,
    DROP_WITHIN_MS,
    SIZES,
    judgeCloseUp,
    judgeControl,
    mapCloseUpUnreached,
    roomOfPicture,
    type CloseUpRun,
} from '../tools/ui-check-map-closeup.mjs';
import {
    judgeFloorKept,
    judgeRunFloors,
    pickCloseRooms,
} from '../tools/ui-check-map-closeup-floor.mjs';
import {
    judgeAsks,
    judgeLostRequest,
    judgeNothingHeld,
} from '../tools/ui-check-map-closeup-judges.mjs';
import { installWatch } from '../tools/ui-check-map-closeup-page.mjs';

const verdicts = (run: (expect: (ok: boolean, msg: string) => void) => void): string[] => {
    const out: string[] = [];
    run((ok, msg) => void (ok || out.push(msg)));
    return out;
};

describe('MAP-620: the asks, the holds after a drop and a lost request are judged', () => {
    const ask = (zoom: number, zooming = false) => ({ id: 'close-hall-mid-s', zoom, zooming });

    it('MAP-615: an ask is judged where it was made: under the layer from, or while zooming, fails', () => {
        expect(verdicts(e => judgeAsks('x', [ask(2), ask(3.2)], 2, e))).toEqual([]);
        expect(verdicts(e => judgeAsks('x', [ask(1.5)], 2, e))).toEqual([
            expect.stringContaining('MAP-615'),
        ]);
        expect(verdicts(e => judgeAsks('x', [ask(3.2, true)], 2, e))).toEqual([
            expect.stringContaining('MAP-612'),
        ]);
    });

    it('MAP-616: a made picture still holding its src after a zoom out or a floor change fails; none passes', () => {
        expect(verdicts(e => judgeNothingHeld('x', 'the zoom out', [], e))).toEqual([]);
        expect(
            verdicts(e => judgeNothingHeld('x', 'the zoom out', ['close-hall-mid-l'], e)),
        ).toEqual([expect.stringContaining('close-hall-mid-l')]);
        expect(
            verdicts(e => judgeNothingHeld('x', 'a change of floor', ['close-hall-se-s'], e)),
        ).toEqual([expect.stringContaining('a change of floor')]);
    });

    const lost = {
        aborted: 1,
        urls: ['/maps/close-hall-mid-s.webp', '/maps/close-hall-mid-s.webp?again=1'],
        picture: 'close-hall-mid-s',
        drawn: true,
        neither: [] as string[],
    };

    it('MAP-617: a lost request followed by a retry, the room drawn and no frame bare passes', () => {
        expect(verdicts(e => judgeLostRequest('x', lost, e))).toEqual([]);
    });

    it.each([
        ['a request that was never lost', { aborted: 0 }, 'MAP-620'],
        ['no retry under its own address', { urls: lost.urls.slice(0, 1) }, 'MAP-617'],
        ['the room never drawn', { drawn: false }, 'MAP-617'],
        ['a frame with neither drawing', { neither: ['hall_mid'] }, 'MAP-617'],
    ])('MAP-617: fails on %s', (_what, over, id) => {
        const out = verdicts(e => judgeLostRequest('x', { ...lost, ...over }, e));
        expect(out).toHaveLength(1);
        expect(out[0]).toContain(id);
    });
});

const good: CloseUpRun = {
    requests: ['close-hall-mid-s', 'close-hall-se-s'],
    drawnAtZoom: ['hall_mid'],
    drawnFar: ['hall_se'],
    neither: [],
    maxBytes: 300_000,
    ringed: ['hall_mid', 'hall_unbuilt'],
    ringBytesMax: BUDGET_BYTES + 1,
    droppedMs: 200,
    outline: { drawn: 0, requests: 0 },
};
const said = (run: Partial<CloseUpRun>) => {
    const out: string[] = [];
    judgeCloseUp('x', { ...good, ...run }, (ok, msg) => void (ok || out.push(msg)));
    return out;
};

describe('MAP-620: the close-picture check judges what the Map did', () => {
    it('MAP-620: a good run passes', () => {
        expect(said({})).toEqual([]);
        expect(SIZES.map(s => s[0])).toEqual(['iPad', 'phone']);
    });

    it('MAP-620: a run that met no close picture fails, and says nothing was measured', () => {
        expect(said({ drawnAtZoom: [] })).toEqual([
            expect.stringContaining('drew no close picture, so nothing was measured'),
        ]);
    });

    it.each([
        ['a request for the room held back', { requests: ['close-hall-held-s'] }, 'MAP-615'],
        ['a request for the room not listed', { requests: ['close-hall-unbuilt-l'] }, 'MAP-615'],
        ['the held-back room drawn', { drawnFar: ['hall_se', 'hall_held'] }, 'MAP-615'],
        ['no picture of the middle room', { drawnAtZoom: ['hall_nw'] }, 'MAP-614'],
        ['no picture at the far side', { drawnFar: [] }, 'MAP-608'],
        ['a frame with a room with neither drawing', { neither: ['hall_mid'] }, 'MAP-614'],
        ['pictures over the budget', { maxBytes: BUDGET_BYTES + 1 }, 'MAP-610'],
        ['an unlisted room never inside the ring', { ringed: ['hall_mid'] }, 'MAP-615'],
        ['a budget that never had to act', { ringBytesMax: BUDGET_BYTES }, 'MAP-610'],
        ['pictures never dropped', { droppedMs: null }, 'MAP-611'],
        ['pictures dropped late', { droppedMs: DROP_WITHIN_MS + 1 }, 'MAP-611'],
        ['Outline drawing one', { outline: { drawn: 1, requests: 0 } }, 'MAP-618'],
        ['Outline asking for one', { outline: { drawn: 0, requests: 1 } }, 'MAP-618'],
    ] as Array<[string, Partial<CloseUpRun>, string]>)('MAP-620: fails on %s', (_what, run, id) => {
        const out = said(run);
        expect(out).toHaveLength(1);
        expect(out[0]).toContain(id);
    });

    it('MAP-620: the control run fails when the held-back room is never asked for at the level that shows it', () => {
        const said = (requests: string[]) => {
            const out: string[] = [];
            judgeControl('x', requests, (ok, msg) => void (ok || out.push(msg)));
            return out;
        };
        expect(said(['close-hall-mid-s', 'close-hall-held-s'])).toEqual([]);
        expect(said(['close-hall-mid-s'])).toEqual([expect.stringContaining('MAP-615')]);
        expect(said(['close-hall-held-s', 'close-hall-unbuilt-s'])).toEqual([
            expect.stringContaining('MAP-615'),
        ]);
    });

    it('MAP-620: a picture file is named for its room', () => {
        expect(roomOfPicture('close-hall-nw-s')).toBe('hall_nw');
        expect(roomOfPicture('close-hall-held-l')).toBe('hall_held');
    });

    it('MAP-620: a full run in which an engine at a size met no picture fails; a run over some games is excused', () => {
        expect(mapCloseUpUnreached(undefined, new Set())).toHaveLength(4);
        const all = new Set(['chrome, iPad', 'chrome, phone', 'webkit, iPad', 'webkit, phone']);
        expect(mapCloseUpUnreached(undefined, all)).toEqual([]);
        expect(mapCloseUpUnreached('doom', new Set())).toEqual([]);
    });
});

/* The page's own clock for the drop (MAP-616, MAP-611): installWatch run against a made-up window whose
 * clock, timer and pictures the test moves. */
describe('MAP-616: the drop is timed on the page, not on the test process', () => {
    afterEach(() => vi.unstubAllGlobals());

    function pageWith() {
        let now = 1000;
        let tick: () => void = () => undefined;
        let changed: () => void = () => undefined;
        const page = { width: '300px', images: 3 };
        class Img {
            private value = '';
            get src() {
                return this.value;
            }
            set src(v: string) {
                this.value = v;
            }
        }
        const fake = {
            Image: class {},
            HTMLImageElement: Img,
            performance: { now: () => now },
            setInterval: (fn: () => void) => void (tick = fn),
            MutationObserver: class {
                constructor(fn: () => void) {
                    changed = fn;
                }
                observe() {}
            },
        };
        const doc = {
            querySelector: () => ({ style: { width: page.width }, getAttribute: () => null }),
            querySelectorAll: () => ({ length: page.images }),
        };
        vi.stubGlobal('window', fake);
        vi.stubGlobal('document', doc);
        installWatch({ fitted: 100 });
        changed(); /* the page has drawn once */
        const watch = (fake as unknown as { closeUpWatch: { dropMs: () => number | null } })
            .closeUpWatch;
        return {
            watch,
            zoomOut: () => {
                page.width = '100px';
                changed();
            },
            /* real time passing with the page's timer running every 50 ms */
            run: (ms: number) => {
                for (let i = 0; i < ms / 50; i++) {
                    now += 50;
                    tick();
                }
            },
            /* real time passing with the page given no time (a held test process, a paused runner) */
            hold: (ms: number) => void (now += ms),
            drop: () => void (page.images = 0),
        };
    }

    it('MAP-616: a drop a little after the zoom out is timed in page milliseconds', () => {
        const p = pageWith();
        p.run(100);
        p.zoomOut();
        p.run(300);
        p.drop();
        p.run(50);
        const ms = p.watch.dropMs();
        expect(ms).not.toBeNull();
        expect(ms).toBeGreaterThanOrEqual(300);
        expect(ms).toBeLessThanOrEqual(400);
    });

    it('MAP-616: 1.5 s in which the page was given no time does not count against the second', () => {
        const p = pageWith();
        p.zoomOut();
        p.drop();
        p.hold(1500);
        p.run(50);
        expect(p.watch.dropMs()).toBeLessThanOrEqual(DROP_WITHIN_MS);
    });

    it('MAP-616: a drop put off by 1.5 s of page time fails the second', () => {
        const p = pageWith();
        p.zoomOut();
        p.run(1500);
        p.drop();
        p.run(50);
        const ms = p.watch.dropMs();
        expect(ms).toBeGreaterThan(DROP_WITHIN_MS);
        expect(said({ droppedMs: ms })).toEqual([expect.stringContaining('MAP-611')]);
    });

    it('MAP-616: a drop that never comes is null, not a time', () => {
        const p = pageWith();
        p.zoomOut();
        p.run(3000);
        expect(p.watch.dropMs()).toBeNull();
    });
});

describe('MAP-620: the floor is picked from whatever the page shows it as', () => {
    type Button = {
        first: () => Button;
        count: () => Promise<number>;
        waitFor: () => Promise<void>;
        click: (o: { timeout: number }) => Promise<void>;
    };
    /* a page with no dropdown for the first `looks` looks, then with one (MAP-16) */
    const pageTurning = (looks: number) => {
        const done: string[] = [];
        let seen = 0;
        const button: Button = {
            first: () => button,
            count: () => Promise.resolve(0),
            waitFor: () => Promise.reject(new Error('never shown')),
            click: ({ timeout }) => {
                /* without a limit of its own a press waits two minutes, and nothing looks again */
                expect(timeout).toBeLessThanOrEqual(2000);
                if (seen > looks || looks === 0) return Promise.reject(new Error('no such button'));
                /* the button was replaced between the look and the press */
                if (seen === looks) return Promise.reject(new Error('button gone'));
                done.push('button');
                return Promise.resolve();
            },
        };
        /* its option, by its name: there to read, and not the one chosen */
        const option = {
            first: () => option,
            count: () => Promise.resolve(0),
            waitFor: () => Promise.reject(new Error('never shown')),
            getAttribute: () => Promise.resolve('close'),
        };
        const select = {
            count: () => Promise.resolve(++seen > looks ? 1 : 0),
            selectOption: (value: string) => {
                done.push(`select ${value}`);
                return Promise.resolve();
            },
        };
        return {
            done,
            page: {
                locator: (css: string) =>
                    css.includes('option') ? option : css.includes('select') ? select : button,
            },
        };
    };

    it('MAP-620: a dropdown that comes after the first look is picked from', async () => {
        const { page, done } = pageTurning(1);
        await pickCloseRooms(page, 15_000);
        expect(done).toEqual(['select close']);
    });

    it('MAP-620: a button there to press is pressed once', async () => {
        const { page, done } = pageTurning(5);
        await pickCloseRooms(page, 15_000);
        expect(done).toEqual(['button']);
    });

    /* a slow page: each press lands, by the Map's own rule (one on the floor picked goes back to the
     * player's), and still runs out of time; `goesBack`: the Map leaves the floor by itself meanwhile */
    const slowMap = (by: string, { goesBack = false, shown = false } = {}) => {
        const map = { shown, presses: 0 };
        let seen: () => void = () => undefined;
        const press = () => {
            map.presses += 1;
            map.shown = !map.shown;
            if (map.shown) seen();
            if (goesBack) map.shown = false;
            return Promise.reject(new Error('timed out'));
        };
        const page = {
            locator: (css: string) => {
                const there = () => {
                    if (css.includes('select') !== (by === 'dropdown')) return false;
                    if (css.endsWith('.active') || css.endsWith(':checked')) return map.shown;
                    return css.endsWith(':not(.active)') ? !map.shown : true;
                };
                const found = {
                    first: () => found,
                    count: () => Promise.resolve(there() ? 1 : 0),
                    waitFor: () => new Promise<void>(resolve => (seen = resolve)),
                    getAttribute: () => Promise.resolve('close'),
                    click: press,
                    selectOption: press,
                };
                return found;
            },
        };
        return { map, page };
    };
    const pickOn = async (page: Parameters<typeof pickCloseRooms>[0]) => {
        let clock = 0;
        await pickCloseRooms(page, 15_000, () => (clock += 2000));
    };

    it.each([
        ['button', 'and the floor shows', false],
        ['button', 'and the floor then goes back by itself', true],
        ['dropdown', 'and the floor shows', false],
        ['dropdown', 'and the floor then goes back by itself', true],
    ])(
        'MAP-620: by its %s, a press that lands but runs out of time, %s, is not made again',
        async (by, _, goesBack) => {
            const { map, page } = slowMap(by, { goesBack });
            await pickOn(page);
            expect(map).toEqual({ shown: !goesBack, presses: 1 });
        },
    );

    it.each(['button', 'dropdown'])(
        'MAP-620: the floor already shown is not picked again by its %s, which would leave it',
        async by => {
            const { map, page } = slowMap(by, { shown: true });
            await pickOn(page);
            expect(map).toEqual({ shown: true, presses: 0 });
        },
    );

    it('MAP-620: a floor that is not the one shown fails, and says which one is', () => {
        expect(verdicts(e => judgeFloorKept('x', 'Close Rooms', e))).toEqual([]);
        expect(verdicts(e => judgeFloorKept('x', 'Entrance Hall', e))).toEqual([
            expect.stringContaining('was picked, and the Map shows "Entrance Hall" (MAP-620)'),
        ]);
        expect(verdicts(e => judgeFloorKept('x', '', e))).toHaveLength(1);
    });

    it('MAP-618: Outline is judged on the floor picked: on another it would draw nothing and pass', () => {
        const floors = { floorKept: 'Close Rooms', floorInOutline: 'Close Rooms' };
        expect(verdicts(e => judgeRunFloors('x', floors, e))).toEqual([]);
        expect(
            verdicts(e => judgeRunFloors('x', { ...floors, floorInOutline: 'Entrance Hall' }, e)),
        ).toEqual([expect.stringContaining('x, in Outline: ')]);
        expect(
            verdicts(e => judgeRunFloors('x', { ...floors, floorKept: 'Entrance Hall' }, e)),
        ).toEqual([expect.stringMatching(/^x: the floor/)]);
    });

    it('MAP-620: a floor that is never there fails, by its name, when the time is up', async () => {
        const { page } = pageTurning(1000);
        let clock = 0;
        const gone = {
            locator: (css: string) => {
                const found = page.locator(css);
                return css.includes('select')
                    ? found
                    : {
                          first: () => ({
                              count: () => Promise.resolve(0),
                              waitFor: () => Promise.reject(new Error('never shown')),
                              click: () => Promise.reject(new Error('timed out')),
                          }),
                      };
            },
        };
        await expect(pickCloseRooms(gone, 15_000, () => (clock += 2000))).rejects.toThrow(
            /"Close Rooms" could not be picked/,
        );
    });
});
