import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapLandmark, SpoilerLevel } from '@gameslate/sdk';
import type { MapPanelProps } from './map-types.js';
import { MapPanel } from './MapPanel.js';
import { mapPanelProps as props } from './testing/mapPanelProps.js';
import { render } from './testing/render.js';
import { oneLayerMap, pin, state } from './testing/fixtures.js';
import { scopeAt, underSpoilers } from './testing/spoilers.js';

/* SPOILERS-12, SPOILERS-13: the map at a spoiler level, mounted: a "?" pin draws nothing that
 * names it, its tap offers only its Reveal, and a drawn pin's links never name a kept-back one. */

const here = state({ position: null, locationId: 'temple', flags: { seen: false } });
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

    it('a pin the player routed to is drawn by name, at every level', () => {
        const m = mapAt('found', { spotlit: boss });
        expect(m.pinNamed('boss door')).toBeDefined();
        expect(m.pinNamed('?')).toBeUndefined();
    });

    it('a revealed pin is drawn by name', () => {
        const m = mapAt('left', { reveals: ['pin:temple/boss_door'] });
        expect(m.pinNamed('boss door')).toBeDefined();
    });
});
