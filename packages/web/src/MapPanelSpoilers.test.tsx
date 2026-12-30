import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapLandmark, SpoilerLevel } from '@mabelguide/sdk';
import type { MapPanelProps } from './map/map-types.js';
import { MapPanel } from './map/MapPanel.js';
import { mapPanelProps as props } from './testing/mapPanelProps.js';
import { render } from './testing/render.js';
import { cellMap, oneLayerMap, pin, state } from './testing/fixtures.js';
import { scopeAt, underSpoilers } from './testing/spoilers.js';

/* SPOILERS-12, SPOILERS-13: the map at a spoiler level, mounted: a "?" pin draws nothing that
 * names it, its tap offers only its Reveal, and a drawn pin's links never name a kept-back one. */

const here = state({ position: null, locationId: 'temple', flags: { seen: false, b: false } });
const boss = pin('boss_door', {
    world: [40, 0, 40],
    revealWhen: { flag: 'seen' },
    context: 'Guarded by the Phantom',
});
const lever = pin('lever', {
    kind: 'entry',
    world: [60, 0, 60],
    links: [{ label: 'Opens', to: 'boss_door' }],
});

function mapAt(
    level: SpoilerLevel,
    over: { spotlit?: MapLandmark; reveals?: string[]; panel?: Partial<MapPanelProps> } = {},
) {
    const onReveal = vi.fn<(key: string) => void>();
    const r = render(
        underSpoilers(
            <MapPanel
                {...props({
                    gameState: here,
                    mapConfig: oneLayerMap([boss, lever]),
                    getSpotHint: lm => (lm ? { title: lm.label, tier1: '', landmark: lm } : null),
                    ...(over.spotlit
                        ? {
                              spotlight: {
                                  target: { landmarkId: over.spotlit.id, label: 'Here' },
                                  seq: 1,
                              },
                          }
                        : {}),
                    ...over.panel,
                })}
            />,
            scopeAt(level, { state: here, reveals: over.reveals }),
            onReveal,
        ),
    );
    const pinNamed = (name: string) =>
        [...r.container.querySelectorAll<HTMLButtonElement>('button.map-landmark')].find(
            b => b.title.endsWith(`: ${name}`) || b.title.startsWith(`${name} (`),
        );
    return { ...r, onReveal, pinNamed };
}

const tap = (el: HTMLElement | undefined) => {
    if (!el) throw new Error('no such pin');
    act(() => el.click());
};

describe('SPOILERS-12: the map at a spoiler level', () => {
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

    it('a "?" pin carries no name, picture or glyph, and its tap offers only its Reveal', () => {
        const m = mapAt('left');
        expect(m.container.textContent).not.toMatch(/boss|Phantom/i);
        const unseen = m.pinNamed('?');
        expect(unseen).toBeDefined();
        expect(unseen?.querySelector('img, svg, .landmark-token')).toBeNull();
        tap(unseen);
        const card = m.container.querySelector('.spot-popover');
        expect(card?.classList.contains('is-unseen')).toBe(true);
        expect(card?.textContent).not.toMatch(/boss|Phantom/i);
        tap(m.button('Reveal'));
        expect(m.onReveal).toHaveBeenCalledWith('pin:temple/boss_door');
    });

    it('MAP-34: a "?" pin\'s card closes Map Options', () => {
        const onToggleOptions = vi.fn();
        const m = mapAt('left', { panel: { optionsOpen: true, onToggleOptions } });
        tap(m.pinNamed('?'));
        expect(m.container.querySelector('.spot-popover.is-unseen')).not.toBeNull();
        expect(onToggleOptions).toHaveBeenCalledTimes(1);
    });

    it('a "?" pin draws neither the picture nor the glyph a drawn one would', () => {
        const art = (pinBoss: MapLandmark): Partial<MapPanelProps> => ({
            mapConfig: oneLayerMap([pinBoss, lever]),
            pinRules: [{ id: 'r', match: { ids: ['boss_door'] }, icon: 'boss' }],
            localIcons: new Set(['boss']),
        });
        /* the boss pin itself, by name at Everything and as the "?" below it */
        const bossPin = (level: SpoilerLevel, panel: Partial<MapPanelProps>) => {
            const m = mapAt(level, { panel });
            const found = m.pinNamed(level === 'all' ? 'boss door' : '?');
            if (!found) throw new Error(`no boss pin at ${level}`);
            return found;
        };
        const token = (level: SpoilerLevel) =>
            bossPin(level, art(boss)).querySelector('.landmark-token img');
        expect(token('all')).not.toBeNull();
        expect(token('left')).toBeNull();
        const glyphed = { ...boss, category: 'bosses' };
        const glyph = (level: SpoilerLevel) =>
            bossPin(level, {
                mapConfig: oneLayerMap([glyphed, lever]),
                pinCategories: [
                    { id: 'bosses', label: 'Bosses', shownByDefault: true, icon: 'key' },
                ],
            }).querySelector('.landmark-token.is-glyph');
        expect(glyph('all')).not.toBeNull();
        expect(glyph('left')).toBeNull();
    });

    it("a drawn pin's links never name a pin the level keeps back", () => {
        const m = mapAt('left');
        tap(m.pinNamed('lever'));
        expect(m.container.querySelector('.spot-popover')).not.toBeNull();
        expect(m.container.querySelector('.pin-links')).toBeNull();
        expect(m.container.textContent).not.toMatch(/boss/i);
        /* at Everything, the same link names it */
        const all = mapAt('all');
        tap(all.pinNamed('lever'));
        expect(all.container.querySelector('.pin-links')?.textContent).toContain('boss door');
    });

    it("MAP-99: a drawn pin's links never name a pin in a cell the level leaves out", () => {
        const vault = pin('vault', { kind: 'entry', world: [40, 0, 40], cell: 'b' });
        const gate = pin('gate', {
            kind: 'entry',
            world: [60, 0, 60],
            links: [{ label: 'Opens', to: 'vault' }],
        });
        const opens = (level: SpoilerLevel) => {
            const m = mapAt(level, { panel: { mapConfig: cellMap([vault, gate], ['b']) } });
            tap(m.pinNamed('gate'));
            return m.container.querySelector('.pin-links')?.textContent ?? '';
        };
        expect(opens('found')).toBe('');
        expect(opens('all')).toContain('vault');
    });

    /* SPOILERS-60 replaces "drawn by name": the route goes there, the pin keeps its "?" */
    it('a pin the player routed to keeps its "?" below Everything', () => {
        const m = mapAt('found', { spotlit: boss });
        expect(m.pinNamed('boss door')).toBeUndefined();
        expect(m.pinNamed('?')).toBeDefined();
        expect(mapAt('all', { spotlit: boss }).pinNamed('boss door')).toBeDefined();
    });

    it('a revealed pin is drawn by name', () => {
        const m = mapAt('left', { reveals: ['pin:temple/boss_door'] });
        expect(m.pinNamed('boss door')).toBeDefined();
    });

    /* regression: a pin drawn by name with its context held back offered no Reveal for it */
    it("SPOILERS-24: a pin whose context is held back offers that context's own Reveal, then shows it", () => {
        const chest = pin('chest', {
            kind: 'poi',
            world: [20, 0, 20],
            context: 'Holds the Boss Key',
            contextRevealWhen: { flag: 'seen' },
        });
        const panel = {
            mapConfig: oneLayerMap([chest, lever]),
            getSpotHint: (lm: MapLandmark | null) =>
                lm ? { title: lm.label, tier1: lm.context ?? 'No context', landmark: lm } : null,
        };
        const m = mapAt('left', { panel });
        tap(m.pinNamed('chest'));
        const card = () => m.container.querySelector('.spot-popover');
        expect(card()?.textContent).not.toContain('Boss Key');
        const row = card()?.querySelector('.spot-held-context');
        expect(row?.getAttribute('data-unseen')).toBe('pin-context:temple/chest');
        tap(row?.querySelector<HTMLButtonElement>('.reveal-btn') ?? undefined);
        expect(m.onReveal).toHaveBeenCalledWith('pin-context:temple/chest');
        /* the card opens again on the pin as it is, context and all */
        expect(card()?.textContent).toContain('Holds the Boss Key');
        /* once revealed it offers no Reveal; at Everything there's none to offer */
        const revealed = mapAt('left', { panel, reveals: ['pin-context:temple/chest'] });
        tap(revealed.pinNamed('chest'));
        expect(revealed.container.querySelector('.spot-held-context')).toBeNull();
        const all = mapAt('all', { panel });
        tap(all.pinNamed('chest'));
        expect(all.container.querySelector('.spot-held-context')).toBeNull();
    });

    it("SPOILERS-45: a sealed chest's card says its context and offers a Reveal for what it holds", () => {
        const chest = pin('chest', {
            kind: 'poi',
            world: [20, 0, 20],
            context: 'Read 600 / 1000 A.D. as the two eras.',
            holds: 'Holds Tonic.',
        });
        const panel = {
            mapConfig: oneLayerMap([chest, lever]),
            getSpotHint: (lm: MapLandmark | null) =>
                lm
                    ? {
                          title: lm.label,
                          tier1: [lm.context, lm.holds].filter(Boolean).join(' '),
                          landmark: lm,
                      }
                    : null,
        };
        const m = mapAt('left', { panel });
        tap(m.pinNamed('chest'));
        const card = () => m.container.querySelector('.spot-popover');
        expect(card()?.textContent).toContain('600 / 1000 A.D.');
        expect(card()?.textContent).not.toContain('Tonic');
        const row = card()?.querySelector('.spot-held-context');
        expect(row?.getAttribute('data-unseen')).toBe('pin-holds:temple/chest');
        tap(row?.querySelector<HTMLButtonElement>('.reveal-btn') ?? undefined);
        expect(m.onReveal).toHaveBeenCalledWith('pin-holds:temple/chest');
        expect(card()?.textContent).toContain('600 / 1000 A.D.');
    });

    /* a nudge points at a pin by its raw landmark: the card it opens must hold back the context too */
    it.each([
        ['banner', 'trail-tag-label'],
        ['highlight', 'map-stage'],
    ])(
        'MAP-103: the nudge %s opens an enemy or person whose context is held back without it',
        (way, cls) => {
            /* the highlight tap reads the stage's rect to place the click: give it the 100 x 100 viewBox */
            if (way === 'highlight') {
                vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
                    new DOMRect(0, 0, 100, 100),
                );
            }
            for (const kind of ['enemy', 'npc'] as const) {
                const foe = pin('foe', {
                    kind,
                    world: [20, 0, 20],
                    context: 'Weak to fire',
                    contextRevealWhen: { flag: 'seen' },
                });
                const getSpotHint = vi.fn((lm: MapLandmark | null) =>
                    lm
                        ? { title: lm.label, tier1: lm.context ?? 'No context', landmark: lm }
                        : null,
                );
                const m = mapAt('left', {
                    panel: {
                        mapConfig: oneLayerMap([foe]),
                        getSpotHint,
                        activeTrail: {
                            seq: 1,
                            trail: {
                                label: 'Nudge',
                                nudgeOnly: true,
                                waypoints: [{ landmarkId: 'foe', world: [20, 0, 20] }],
                            },
                        },
                        spotlight: { target: { landmarkId: 'foe', label: 'Foe' }, seq: 1 },
                    },
                });
                tap(m.container.querySelector<HTMLElement>(`.${cls}`) ?? undefined);
                expect(getSpotHint).toHaveBeenCalled();
                for (const [lm] of getSpotHint.mock.calls) expect(lm?.context).toBeUndefined();
                expect(m.container.querySelector('.spot-popover')?.textContent).not.toContain(
                    'fire',
                );
            }
        },
    );

    it('MAP-517: a numbered pin kept back as a "?" has no square and no number', () => {
        const secret = { ...boss, requiresObjective: 'o' };
        const panel = {
            mapConfig: oneLayerMap([secret, lever]),
            activeObjectiveIds: new Set(['o']),
            activeObjectives: [{ id: 'o', label: 'Secret 3 of 4' }],
        };
        const kept = mapAt('left', { panel });
        expect(kept.pinNamed('?')).toBeDefined();
        expect(kept.container.querySelector('.number-square')).toBeNull();
        expect(kept.container.innerHTML).not.toContain('Secret 3');
        const shown = mapAt('all', { panel });
        expect(shown.container.querySelector('.number-square')?.textContent).toBe('3');
    });
});
