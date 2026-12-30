import { act, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MapPanel } from './MapPanel.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { fakeGl } from '../testing/fakeGl.js';
import { render } from '../testing/render.js';
import { oneLayerMap, pin, pos, state } from '../testing/fixtures.js';
import { stubFloorWidths } from '../testing/floorWidths.js';

/* The map panel mounted in jsdom: what it does on arrival, before any interaction. */

function twoFloors() {
    const map = oneLayerMap([]);
    const [layer] = map.layers;
    if (!layer) throw new Error('no layer');
    return { ...map, layers: [layer, { ...layer, id: 'f2', name: 'f2' }] };
}

/* Map Options open and close as the app's shell does it: the panel asks, the owner toggles */
function OptionsHarness({ openAtStart }: { openAtStart: boolean }) {
    const [open, setOpen] = useState(openAtStart);
    return (
        <MapPanel
            {...props({
                optionsOpen: open,
                onToggleOptions: () => setOpen(o => !o),
                getSpotHint: lm => (lm ? { title: lm.label, tier1: '', landmark: lm } : null),
            })}
        />
    );
}

describe('MapPanel on arrival', () => {
    beforeEach(() => {
        /* the floorplan SVG isn't needed here; a failed fetch leaves the raw map */
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('COOP-05: draws each partner here as a coloured arrow apart from the player, and none from another level', () => {
        const r = render(
            <MapPanel
                {...props({
                    gameState: state({
                        position: pos(10, 0, 10),
                        partners: [
                            {
                                player: 2,
                                locationId: 'temple',
                                position: { ...pos(40, 0, 40), headingDeg: 90 },
                            },
                            { player: 3, locationId: 'temple', position: { x: 60, y: 0, z: 60 } },
                            { player: 4, locationId: 'elsewhere', position: pos(50, 0, 50) },
                        ],
                    }),
                })}
            />,
        );
        const drawn = [...r.container.querySelectorAll<HTMLElement>('.partner-pin')];
        expect(drawn.map(el => el.dataset.player)).toEqual(['2', '3']);
        expect(drawn.map(el => el.querySelector('.partner-tag')?.textContent)).toEqual([
            'Player 2',
            'Player 3',
        ]);
        /* each its own colour, and not the player's marker */
        expect(drawn[0]?.className).toMatch(/\bpartner-hue-1\b/);
        expect(drawn[1]?.className).toMatch(/\bpartner-hue-2\b/);
        expect(drawn.map(el => el.querySelector('.partner-mark')?.getAttribute('class'))).toEqual([
            'partner-mark partner-hue-1',
            'partner-mark partner-hue-2',
        ]);
        expect(drawn.some(el => el.classList.contains('player-pin'))).toBe(false);
        /* a heading draws the arrow; a partner whose heading the game doesn't give is a dot */
        expect(drawn[0]?.querySelector('[data-testid=partner-facing]')).not.toBeNull();
        expect(drawn[1]?.querySelector('[data-testid=partner-facing]')).toBeNull();
        expect(r.container.textContent).not.toContain('Player 4');
    });

    it("COOP-05: a partner's arrow turns with where they face", () => {
        const facing = (headingDeg: number) => {
            const r = render(
                <MapPanel
                    {...props({
                        gameState: state({
                            partners: [
                                {
                                    player: 2,
                                    locationId: 'temple',
                                    position: { ...pos(40, 0, 40), headingDeg },
                                },
                            ],
                        }),
                    })}
                />,
            );
            const arrow = r.container.querySelector('[data-testid=partner-facing]');
            const turn = arrow?.getAttribute('transform') ?? null;
            r.unmount();
            return turn;
        };
        expect(facing(0)).toMatch(/^rotate\(/);
        expect(facing(90)).not.toBe(facing(0));
        expect(facing(180)).not.toBe(facing(90));
    });

    it("COOP-06: an attract demo's co-op reel draws its partners live, on the title", () => {
        const r = render(
            <MapPanel
                {...props({
                    gameState: state({
                        phase: 'title',
                        flags: { attract_demo: true },
                        partners: [{ player: 2, locationId: 'temple', position: pos(40, 0, 40) }],
                    }),
                })}
            />,
        );
        expect(
            [...r.container.querySelectorAll<HTMLElement>('.partner-pin')].map(
                el => el.dataset.player,
            ),
        ).toEqual(['2']);
    });

    it('MAP-01: names the place under its floor buttons (the maintainer, 2026-12-09)', () => {
        const r = render(
            <MapPanel {...props({ mapConfig: twoFloors(), place: { title: 'Street' } })} />,
        );
        expect(
            r.container.querySelector('.map-floors-and-place ~ .map-place-row .map-place-caption')
                ?.textContent,
        ).toBe('Street');
    });

    it('MAP-37, MAP-38: floor buttons show a floor`s own level, the caption the level above it', () => {
        const map = twoFloors();
        const [a, b] = map.layers;
        if (!a || !b) throw new Error('no floors');
        const layers = [
            {
                ...a,
                name: 'Wine Cellar - Gallows',
                levels: ['Lea Monde', 'Wine Cellar', 'Gallows'],
            },
            { ...b, name: 'Wine Cellar - Vault', levels: ['Lea Monde', 'Wine Cellar', 'Vault'] },
        ];
        const r = render(
            <MapPanel
                {...props({
                    mapConfig: { ...map, layers },
                    place: { title: 'Wine Cellar' },
                })}
            />,
        );
        const buttons = [...r.container.querySelectorAll('button.fl-btn')];
        const caption = r.container.querySelector('.map-place-caption')?.textContent;
        expect(buttons.map(x => x.textContent)).toEqual(['Gallows', 'Vault']);
        expect(caption).toBe('Wine Cellar');
        /* no level is said twice on the screen: the caption names none of the buttons */
    });

    it('MAP-37: a place with one floor has no buttons, and its caption is its own name', () => {
        const map = oneLayerMap([]);
        const [a] = map.layers;
        if (!a) throw new Error('no floor');
        const layers = [{ ...a, levels: ['Knee-Deep in the Dead', 'Hangar'] }];
        const r = render(
            <MapPanel
                {...props({
                    mapConfig: { ...map, layers },
                    place: { title: 'Hangar' },
                })}
            />,
        );
        expect(r.container.querySelectorAll('button.fl-btn')).toHaveLength(0);
        expect(r.container.querySelector('.map-place-caption')?.textContent).toBe('Hangar');
    });

    it('MAP-37: the caption follows the floor shown when floors sit in different levels', () => {
        const map = twoFloors();
        const [a, b] = map.layers;
        if (!a || !b) throw new Error('no floors');
        const layers = [
            { ...a, levels: ['Lea Monde', 'Wine Cellar', 'Gallows'] },
            { ...b, levels: ['Lea Monde', 'Chapel', 'Nave'] },
        ];
        const r = render(<MapPanel {...props({ mapConfig: { ...map, layers } })} />);
        const caption = () => r.container.querySelector('.map-place-caption')?.textContent;
        expect(caption()).toBe('Wine Cellar');
        act(() => {
            r.container.querySelectorAll<HTMLElement>('button.fl-btn')[1]?.click();
        });
        expect(caption()).toBe('Chapel');
    });

    it('MAP-09: with no floor buttons, names the place in their corner, not a row below', () => {
        const r = render(<MapPanel {...props({ place: { title: 'Street' } })} />);
        expect(r.container.querySelectorAll('button.fl-btn')).toHaveLength(0);
        expect(
            r.container.querySelector('.map-floors-and-place > .map-place-caption')?.textContent,
        ).toBe('Street');
        expect(r.container.querySelector('.map-place-row')).toBeNull();
    });

    it('MAP-06: shows floor buttons only when there is more than one floor', () => {
        const one = render(<MapPanel {...props()} />);
        expect(one.container.querySelectorAll('button.fl-btn')).toHaveLength(0);
        const r = render(<MapPanel {...props({ mapConfig: twoFloors() })} />);
        expect([...r.container.querySelectorAll('button.fl-btn')].map(b => b.textContent)).toEqual([
            'f1',
            'f2',
        ]);
    });

    it('MAP-16: with no room for the floor buttons, a floor chosen in the dropdown is shown', () => {
        stubFloorWidths({ rowPx: 900, roomPx: 200 });
        const r = render(<MapPanel {...props({ mapConfig: twoFloors() })} />);
        expect(r.container.querySelectorAll('button.fl-btn')).toHaveLength(0);
        const select = r.container.querySelector<HTMLSelectElement>('select.fl-select');
        if (!select) throw new Error('no floor dropdown');
        expect(select.value).toBe('f1');
        act(() => {
            select.value = 'f2';
            select.dispatchEvent(new Event('change', { bubbles: true }));
        });
        expect(select.value).toBe('f2');
        expect(r.container.querySelector('.map-img')?.getAttribute('alt')).toBe('f2');
        /* the place name stays under it (MAP-01) */
        expect(r.container.querySelector('.map-place-row .map-place-caption')).not.toBeNull();
    });

    /* Regression (review): the stage took a tap on the floor dropdown for a tap on the map, so
     * opening the dropdown closed whatever card was open (the stage skipped only buttons) */
    it('MAP-16: tapping the floor dropdown leaves an open card open', () => {
        stubFloorWidths({ rowPx: 900, roomPx: 200 });
        const r = render(<MapPanel {...props({ mapConfig: twoFloors() })} />);
        r.click(r.container.querySelector<HTMLElement>('button[aria-label="Note"]') ?? undefined);
        expect(r.container.querySelector('.spot-popover')).not.toBeNull();
        const select = r.container.querySelector('select.fl-select');
        if (!select) throw new Error('no floor dropdown');
        act(() => {
            select.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        });
        expect(r.container.querySelector('.spot-popover')).not.toBeNull();
    });

    /* Regression (2026-12-18): a pin's card opened beside Map Options, which stayed open over the
     * route banner's "Clear route" (ui:demo's live-marker step timed out on it) */
    it("MAP-34: opening a pin's card closes Map Options", () => {
        const r = render(<OptionsHarness openAtStart />);
        expect(r.container.querySelector('.panel-config-pop')).not.toBeNull();
        r.click(r.container.querySelector<HTMLElement>('button.map-landmark') ?? undefined);
        expect(r.container.querySelector('.spot-popover')).not.toBeNull();
        expect(r.container.querySelector('.panel-config-pop')).toBeNull();
    });

    it("MAP-34: opening a pin's card with Map Options closed leaves them closed", () => {
        const r = render(<OptionsHarness openAtStart={false} />);
        r.click(r.container.querySelector<HTMLElement>('button.map-landmark') ?? undefined);
        expect(r.container.querySelector('.spot-popover')).not.toBeNull();
        expect(r.container.querySelector('.panel-config-pop')).toBeNull();
    });

    /* Regression (MapPanel split, #11): the new-place reset ran after the spotlight focus and
     * zoomed straight back out, so "On Map" opened the whole map instead of the objective. */
    it('opens zoomed in on a spotlight that was set before it mounted', async () => {
        const r = render(
            <MapPanel
                {...props({ spotlight: { target: { landmarkId: 'target', label: 'T' }, seq: 1 } })}
            />,
        );
        await act(async () => {});
        expect(r.container.querySelector('.map-stage')?.className).toMatch(/\bis-zoomed\b/);
    });

    it('opens on the whole map without one', async () => {
        const r = render(<MapPanel {...props()} />);
        await act(async () => {});
        expect(r.container.querySelector('.map-stage')?.className).not.toMatch(/\bis-zoomed\b/);
    });
});

describe("MAP-108: an objective's pin is called by the objective's numbered label", () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    const hangar = pin('hangar', {
        label: 'Locate secret hangar',
        kind: 'objective',
        requiresObjective: 'hangar_obj',
        world: [50, 0, 50],
    });
    const tags = (r: { container: HTMLElement }) =>
        [...r.container.querySelectorAll('.landmark-tag')].map(el => el.textContent);

    it.each([
        ['second on one difficulty', '2. Locate secret hangar'],
        ['third on another', '3. Locate secret hangar'],
    ])(
        'MAP-108, MAP-512: draws the pin as %s: its square, its tag and its title',
        (_name, label) => {
            const r = render(
                <MapPanel
                    {...props({
                        mapConfig: oneLayerMap([hangar]),
                        activeObjectiveIds: new Set(['hangar_obj']),
                        activeObjectives: [{ id: 'hangar_obj', label }],
                    })}
                />,
            );
            expect(tags(r)).toEqual(['Locate secret hangar']);
            expect(r.container.querySelector('.map-landmark .number-square')?.textContent).toBe(
                label.charAt(0),
            );
            expect(r.container.querySelector<HTMLElement>('.map-landmark')?.title).toBe(
                `Tap for options: ${label}`,
            );
        },
    );

    it('keeps the pin its own label when its objective is not active', () => {
        const r = render(
            <MapPanel
                {...props({
                    mapConfig: oneLayerMap([{ ...hangar, requiresObjective: undefined }]),
                    activeObjectives: [{ id: 'hangar_obj', label: '3. Locate secret hangar' }],
                })}
            />,
        );
        expect(tags(r)).toContain('Locate secret hangar');
    });

    /* two pins 1 unit apart on a 100-unit map: well inside a square's width at the overview */
    const near = [
        pin('s1', { requiresObjective: 'o1', world: [50, 0, 50] }),
        pin('s2', { requiresObjective: 'o2', world: [51, 0, 50] }),
    ];
    const secrets = [
        { id: 'o1', label: 'Secret 1 of 2' },
        { id: 'o2', label: 'Secret 2 of 2' },
    ];
    const lefts = (labels: typeof secrets, groupPinsBelowZoom: number) => {
        const base = props({
            mapConfig: oneLayerMap(near),
            activeObjectiveIds: new Set(['o1', 'o2']),
            activeObjectives: labels,
        });
        const r = render(
            <MapPanel {...base} mapOptions={{ ...base.mapOptions, groupPinsBelowZoom }} />,
        );
        return [...r.container.querySelectorAll<HTMLElement>('.map-landmark')].map(el =>
            parseFloat(el.style.left),
        );
    };
    const gap = ([a, b]: number[]) => Math.abs((b ?? NaN) - (a ?? NaN));

    it('MAP-514: two numbered pins on each other part while the Map groups pins', () => {
        const unnumbered = secrets.map(o => ({ ...o, label: 'A secret' }));
        const own = gap(lefts(unnumbered, 2));
        expect(own).toBeGreaterThan(0);
        expect(gap(lefts(secrets, 2))).toBeGreaterThan(own);
        /* 1x: grouping off, each on its own spot */
        expect(gap(lefts(secrets, 1))).toBeCloseTo(own);
    });
});

describe('MAP-586: the Map says why its picture is not drawn', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });
    it('a mesh that did not come is said over the bottom tools', async () => {
        vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Load failed')));
        /* the picture beside the mesh fails at once, as jsdom loads none */
        class NoImage {
            onerror?: () => void;
            set src(_: string) {
                queueMicrotask(() => this.onerror?.());
            }
        }
        vi.stubGlobal('Image', NoImage);
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeGl().gl as never);
        const [floor] = props().mapConfig.layers;
        const r = render(
            <MapPanel {...props({ gameId: 'g', localMeshes: new Set([floor?.id ?? '']) })} />,
        );
        await act(() => new Promise<void>(done => setTimeout(done, 20)));
        const notes = [...r.container.querySelectorAll('.map-bar-bottom [role=status]')];
        expect(notes.map(n => n.textContent)).toContain(
            'This map’s picture couldn’t be loaded from the PC. Trying again.',
        );
        r.unmount();
    });
});
