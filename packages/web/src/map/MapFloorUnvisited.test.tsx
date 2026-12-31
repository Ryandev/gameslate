import fs from 'node:fs';
import path from 'node:path';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SpoilerLevel } from '@mabelguide/sdk';
import { MapPanel } from './MapPanel.js';
import { floorUnvisited, noMapYet } from './floorUnvisited.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';
import { cellMap, oneLayerMap, pos, state } from '../testing/fixtures.js';
import type { LocationMapConfig } from '@mabelguide/sdk';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';

/* MAP-377, MAP-378: a floor nobody has been on says so */

const NONE = { a: false, b: false };
const LINE = "You haven't been on this floor yet.";

function layerOf(cells: string[]) {
    const [layer] = cellMap([], cells).layers;
    if (!layer) throw new Error('no layer');
    return layer;
}

const SVG = (cells: string[]) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${cells
        .map(c => `<path data-cell="${c}" d="M0 0L10 10" stroke="#ffffff"/>`)
        .join('')}</svg>`;
const drawn = ['a', 'b'];

describe('MAP-377: floorUnvisited', () => {
    const at = (
        level: SpoilerLevel,
        flags: Record<string, boolean>,
        here = false,
        cells: string[] | null = drawn,
    ) =>
        floorUnvisited({
            layer: layerOf(['a', 'b']),
            level,
            state: state({ flags }),
            playerHere: here,
            drawnCells: cells,
        });

    it.each<[SpoilerLevel, Record<string, boolean>, boolean, boolean]>([
        ['found', NONE, false, true],
        /* a flag the state doesn't hold is unknown, not "not found" */
        ['found', {}, false, false],
        ['found', { a: true, b: false }, false, false],
        ['found', NONE, true, false],
        ['all', NONE, false, false],
    ])('at %s with flags %j, player here %s: %s', (level, flags, here, said) => {
        expect(at(level, flags, here)).toBe(said);
    });

    it('is not said with no state read, no drawing read, or for a floor that holds no cells back', () => {
        const base = { level: 'found' as const, playerHere: false, drawnCells: drawn };
        expect(floorUnvisited({ ...base, layer: layerOf(['a']), state: null })).toBe(false);
        expect(at('found', NONE, false, null)).toBe(false);
        const [plain] = oneLayerMap([]).layers;
        if (!plain) throw new Error('no layer');
        expect(floorUnvisited({ ...base, layer: plain, state: state() })).toBe(false);
    });

    it('MAP-377: a cell the floor does not name is drawn, so it is not unvisited (MAP-19)', () => {
        /* exploredWhen {a, b}, nothing found, plus a corridor c nobody holds back */
        expect(at('found', NONE, false, ['a', 'b', 'c'])).toBe(false);
        expect(at('found', NONE, false, ['a'])).toBe(true);
        expect(at('found', NONE, false, [])).toBe(true);
    });

    it('MAP-377: cells with different conditions: one found is enough to draw', () => {
        expect(at('found', { a: false, b: true }, false, drawn)).toBe(false);
    });
});

describe('MAP-377: the Map says it', () => {
    let svg = SVG(drawn);
    beforeEach(() => {
        svg = SVG(drawn);
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response(svg, { status: 200 }))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    /* two floors: f1 at heights 0 to 5, f2 at 10 to 15, each holding cells a and b back */
    /* `shows` is the floor whose cells the flag `seen` opens: a place with every floor held back says
     * the no-map words instead (MAP-582), so the line needs a floor that shows something */
    const twoFloors = (shows: 'f1' | 'f2' = 'f2'): LocationMapConfig => {
        const map = cellMap([], ['a', 'b']);
        const [layer] = map.layers;
        if (!layer) throw new Error('no layer');
        const open = { exploredWhen: { a: { flag: 'seen' }, b: { flag: 'seen' } } };
        return {
            ...map,
            layers: [
                { ...layer, yRange: [0, 5], ...(shows === 'f1' ? open : {}) },
                {
                    ...layer,
                    id: 'f2',
                    name: 'f2',
                    yRange: [10, 15],
                    ...(shows === 'f2' ? open : {}),
                },
            ],
        };
    };

    const draw = (
        level: SpoilerLevel,
        flags: Record<string, boolean>,
        at: null | ReturnType<typeof pos> = pos(0, 0, 0),
        mapConfig: LocationMapConfig = cellMap([], ['a', 'b']),
    ) => {
        const gameState = state({ position: at, flags });
        return render(
            underSpoilers(
                <MapPanel {...props({ gameState, mapConfig, positionRef: { current: at } })} />,
                scopeAt(level, { state: gameState }),
            ),
        );
    };
    const text = (r: ReturnType<typeof draw>) => r.container.textContent;
    const settle = () => act(() => Promise.resolve());

    it('says it for a floor with nothing found that the player is not on', async () => {
        const r = draw('found', { ...NONE, seen: true }, pos(0, 12, 0), twoFloors());
        await settle();
        /* the player is on f2: the panel shows f2, so pick f1 */
        expect(text(r)).not.toContain(LINE);
        const f1 = [...r.container.querySelectorAll('button')].find(b => b.textContent === 'f1');
        expect(f1).toBeDefined();
        act(() => f1?.click());
        await settle();
        expect(text(r)).toContain(LINE);
    });

    it('MAP-387: the real panel draws the line as a row of its own inside the top bar', async () => {
        const r = draw('found', { ...NONE, seen: true }, pos(0, 12, 0), twoFloors());
        await settle();
        const f1 = [...r.container.querySelectorAll('button')].find(b => b.textContent === 'f1');
        act(() => f1?.click());
        await settle();
        const row = r.container.querySelector('.map-bar-top .map-floor-unvisited-row');
        expect(row?.textContent).toBe(LINE);
        expect(r.container.querySelectorAll('.map-floor-unvisited')).toHaveLength(1);
        expect(row?.parentElement?.classList.contains('map-bar-top')).toBe(true);
        /* the bar's last row: nothing of the bar comes after it */
        expect(row?.nextElementSibling).toBeNull();
    });

    it('is quiet on the floor the player is on, even viewing another and back', async () => {
        const r = draw('found', { ...NONE, seen: true }, pos(0, 2, 0), twoFloors('f1'));
        await settle();
        expect(text(r)).not.toContain(LINE);
        /* viewing f2 while on f1: said; the guard `activeLayer.id === playerLayer.id` */
        const f2 = [...r.container.querySelectorAll('button')].find(b => b.textContent === 'f2');
        act(() => f2?.click());
        await settle();
        expect(text(r)).toContain(LINE);
    });

    it('is not said once a cell is found, at level 3, or with no position read', async () => {
        for (const r of [
            draw('found', { a: true, b: false }),
            draw('all', NONE),
            draw('found', NONE, null),
        ]) {
            await settle();
            expect(text(r)).not.toContain(LINE);
        }
    });

    it('is not said with no state read', async () => {
        const r = render(
            underSpoilers(
                <MapPanel
                    {...props({
                        gameState: null,
                        mapConfig: twoFloors(),
                        positionRef: { current: pos(0, 2, 0) },
                    })}
                />,
                scopeAt('found', { state: null }),
            ),
        );
        await settle();
        expect(text(r)).not.toContain(LINE);
    });

    it('SPOILERS-42: is not said on the unnamed floor opened when every floor is withheld and no position is read', async () => {
        const map = twoFloors();
        const withheld: LocationMapConfig = {
            ...map,
            layers: map.layers.map(l => ({ ...l, revealWhen: { flag: 'never' } })),
        };
        const r = draw('found', NONE, null, withheld);
        await settle();
        expect(text(r)).not.toContain(LINE);
    });

    it('does not say it while a cell the floor never holds back is drawn', async () => {
        svg = SVG(['a', 'b', 'corridor']);
        const r = draw('found', NONE, pos(0, 12, 0), twoFloors());
        await settle();
        const f1 = [...r.container.querySelectorAll('button')].find(b => b.textContent === 'f1');
        act(() => f1?.click());
        await settle();
        expect(text(r)).not.toContain(LINE);
    });
});

const WORDS =
    "You haven't found a map of this place yet. It shows here once you pick it up in the game.";

describe('MAP-582: no map of the place yet, when every floor is held back', () => {
    const floors = (...cells: string[][]) =>
        cells.map((c, i) => ({ ...layerOf(c), id: `f${i + 1}` }));
    const rule = (flags: Record<string, boolean>, drawn: string[] | null = ['a', 'b']) =>
        noMapYet({
            floors: floors(['a', 'b'], ['a', 'b']),
            shownId: 'f1',
            level: 'found',
            state: state({ flags }),
            drawnCells: drawn,
        });

    it('is every floor with every named cell held back, the shown one drawn and read', () => {
        expect(rule(NONE)).toBe(true);
    });
    it('is not when a cell is found, one is not read, the drawing is not read or holds an unnamed cell', () => {
        expect(rule({ a: true, b: false })).toBe(false);
        expect(rule({})).toBe(false);
        expect(rule(NONE, null)).toBe(false);
        expect(rule(NONE, ['a', 'b', 'corridor'])).toBe(false);
    });
    it('is not with no state, at Everything, with no floors, or a floor that names no cells', () => {
        const base = {
            floors: floors(['a']),
            shownId: 'f1',
            level: 'found' as const,
            drawnCells: ['a'],
        };
        expect(noMapYet({ ...base, state: state({ flags: { a: false } }) })).toBe(true);
        expect(noMapYet({ ...base, state: null })).toBe(false);
        expect(noMapYet({ ...base, state: state({ flags: { a: false } }), level: 'all' })).toBe(
            false,
        );
        expect(noMapYet({ ...base, floors: [], state: state() })).toBe(false);
        expect(noMapYet({ ...base, floors: floors([]), state: state() })).toBe(false);
    });

    describe('every field that names cells (the secret sheets of Silent Hill)', () => {
        /* each sheet is one cell under `secretWhen`, "nothing at all, until" the flag, no `exploredWhen` */
        const sheet = (id: string, cell: string, flag: string) => ({
            id,
            secretWhen: { [cell]: { flag } },
        });
        const two = (flags: Record<string, boolean>, drawn: string[] | null = ['p1']) =>
            noMapYet({
                floors: [sheet('f1', 'p1', 'got1'), sheet('f2', 'p2', 'got2')],
                shownId: 'f1',
                level: 'left',
                state: state({ flags }),
                drawnCells: drawn,
            });
        it('two floors, each one secret cell, none held: the words', () => {
            expect(two({ got1: false, got2: false })).toBe(true);
        });
        it('one held (its cell shown): not', () => {
            expect(two({ got1: false, got2: true })).toBe(false);
            expect(two({ got1: true, got2: false })).toBe(false);
        });
        it('the flag unread: the cell is withheld too, but that is not "kept back": no words', () => {
            expect(two({})).toBe(false);
            expect(two({ got1: false })).toBe(false);
        });
        it('a cell the drawing holds and no field names is drawn: no words', () => {
            expect(two({ got1: false, got2: false }, ['p1', 'corridor'])).toBe(false);
        });
        it('`drawnWhen`: a cell unmet counts, one unread does not, and it holds at every level but Everything', () => {
            const mark = (flag: string) => ({ id: 'f1', drawnWhen: { m: { flag } } });
            const at = (flags: Record<string, boolean>, level: 'found' | 'all' = 'found') =>
                noMapYet({
                    floors: [mark('open')],
                    shownId: 'f1',
                    level,
                    state: state({ flags }),
                    drawnCells: ['m'],
                });
            expect(at({ open: false })).toBe(true);
            expect(at({})).toBe(false);
            expect(at({ open: true })).toBe(false);
            expect(at({ open: false }, 'all')).toBe(false);
        });
        it('a cell named by two fields is held when either is unmet', () => {
            const f = {
                id: 'f1',
                exploredWhen: { c: { flag: 'x' } },
                drawnWhen: { c: { flag: 'y' } },
            };
            const at = (flags: Record<string, boolean>) =>
                noMapYet({
                    floors: [f],
                    shownId: 'f1',
                    level: 'found',
                    state: state({ flags }),
                    drawnCells: ['c'],
                });
            expect(at({ x: true, y: false })).toBe(true);
            expect(at({ x: false, y: true })).toBe(true);
            expect(at({ x: true, y: true })).toBe(false);
        });
    });

    describe('in the real Map panel', () => {
        const two = (): LocationMapConfig => {
            const map = cellMap([], ['a', 'b']);
            const [layer] = map.layers;
            if (!layer) throw new Error('no layer');
            return {
                ...map,
                layers: [layer, { ...layer, id: 'f2', name: 'f2', yRange: [10, 15] }],
            };
        };
        let loading = false;
        beforeEach(() => {
            loading = false;
            vi.stubGlobal(
                'fetch',
                vi.fn(() =>
                    loading
                        ? new Promise<Response>(() => undefined)
                        : Promise.resolve(new Response(SVG(drawn), { status: 200 })),
                ),
            );
        });
        afterEach(() => {
            vi.unstubAllGlobals();
        });
        const open = async (flags: Record<string, boolean>, level: SpoilerLevel = 'found') => {
            const gameState = state({ position: null, flags });
            const r = render(
                underSpoilers(
                    <MapPanel
                        {...props({ gameState, mapConfig: two(), positionRef: { current: null } })}
                    />,
                    scopeAt(level, { state: gameState }),
                ),
            );
            await act(() => Promise.resolve());
            return r;
        };
        const tools = (r: ReturnType<typeof render>) =>
            [...r.container.querySelectorAll('.panel-tools button')].map(b => b.textContent);

        it('a place of secret sheets under a floor reveal (no exploredWhen): the words until a sheet is held', async () => {
            const map = two();
            const sheets: LocationMapConfig = {
                ...map,
                layers: map.layers.map((l, i) => ({
                    ...l,
                    exploredWhen: undefined,
                    secretWhen: { a: { flag: `got${i}` }, b: { flag: `got${i}` } },
                    revealWhen: { flag: `got${i}` },
                })),
            };
            const mount = async (flags: Record<string, boolean>) => {
                const gameState = state({ position: null, flags });
                const r = render(
                    underSpoilers(
                        <MapPanel
                            {...props({
                                gameState,
                                mapConfig: sheets,
                                positionRef: { current: null },
                            })}
                        />,
                        scopeAt('found', { state: gameState }),
                    ),
                );
                await act(() => Promise.resolve());
                return r;
            };
            expect((await mount({ got0: false, got1: false })).text()).toContain(WORDS);
            expect((await mount({ got0: true, got1: false })).text()).not.toContain(WORDS);
            expect((await mount({})).text()).not.toContain(WORDS);
        });
        it('every floor held back: the words, in the middle, nothing more, and no Follow', async () => {
            const r = await open(NONE);
            expect(r.container.querySelector('.map-no-map-yet')?.textContent).toBe(WORDS);
            expect(tools(r)).not.toContain('Follow');
            expect(tools(r)).not.toContain('Tilt');
            expect(r.text()).not.toContain("You haven't been on this floor yet.");
        });
        it('a floor that shows something: no words, the tools as before', async () => {
            const r = await open({ a: true, b: false });
            expect(r.text()).not.toContain(WORDS);
            expect(tools(r)).toContain('Follow');
        });
        it('a reveal that is not read is not kept back: no words, the tools as before', async () => {
            const r = await open({});
            expect(r.text()).not.toContain(WORDS);
            expect(tools(r)).toContain('Follow');
        });
        it('a drawing still loading is not kept back: no words, the tools as before', async () => {
            loading = true;
            const r = await open(NONE);
            expect(r.text()).not.toContain(WORDS);
            expect(tools(r)).toContain('Follow');
        });
        it('at Everything it is the map, as ever', async () => {
            const r = await open(NONE, 'all');
            expect(r.text()).not.toContain(WORDS);
            expect(tools(r)).toContain('Follow');
        });
    });
});

describe('MAP-582: the words are drawn over the map, not under it', () => {
    it('gives the words a stacking order above the drawing (below the bars, which hold 8 and 9)', () => {
        const css = fs.readFileSync(path.join(import.meta.dirname, '..', 'styles.css'), 'utf8');
        const start = css.indexOf('\n.map-no-map-yet {');
        const block = css.slice(start, css.indexOf('}', start));
        expect(block).toMatch(/z-index:\s*7;/);
    });
});
