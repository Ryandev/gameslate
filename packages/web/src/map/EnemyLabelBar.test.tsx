import { guardNotNull, type EnemyActor, type PlacedActor } from '@gameslate/sdk';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { oneLayerMap, packData, pin, state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { LiveActorPin } from './MapPins.js';
import { MapStatusBars } from './MapStatusBars.js';
import { SpotPopover, type SpotPopoverProps } from './SpotPopover.js';

/* MAP-300 to MAP-304: an enemy's health on its label, in its card, and not pinned along the top. */

const first = oneLayerMap([]).layers[0];
guardNotNull(first, 'the fixture map has a layer');
const layer = first;
const css = readFileSync('packages/web/src/styles.css', 'utf8');

const enemy = (over: Partial<PlacedActor> = {}): PlacedActor => ({
    id: 'e1',
    label: 'Dracula',
    x: 10,
    y: 0,
    z: 10,
    ...over,
});

function pinFor(actor: PlacedActor, kind: 'enemy' | 'npc' = 'enemy') {
    return render(
        <LiveActorPin
            actor={actor}
            kind={kind}
            view={{ layer, vbW: 100, vbH: 100, angles: { yawDeg: 0, pitchDeg: 90 } }}
            tokenUrl={null}
            onOpen={() => undefined}
        />,
    );
}
const fills = (c: HTMLElement, within = '.enemy-health-fill') =>
    [...c.querySelectorAll<HTMLElement>(within)].map(f => f.style.width);

describe('the bar under the name (MAP-301)', () => {
    it('is in the name label, filled by left / full, and under the pin for a hidden name', () => {
        const c = pinFor(enemy({ health: { left: 30, full: 120 } })).container;
        expect(fills(c, '.landmark-tag .enemy-health-fill')).toEqual(['25%']);
        expect(fills(c, '.enemy-health.is-under-pin .enemy-health-fill')).toEqual(['25%']);
        expect(c.querySelector('.landmark-tag')?.textContent).toBe('Dracula');
    });

    it('is full at full health and never past either end', () => {
        const at = (left: number) =>
            fills(pinFor(enemy({ health: { left, full: 120 } })).container)[0];
        expect(at(120)).toBe('100%');
        expect(at(500)).toBe('100%');
        expect(at(-4)).toBe('0%');
    });

    it.each<[string, PlacedActor['health']]>([
        ['no full amount', { left: 30 }],
        ['a full amount of 0', { left: 0, full: 0 }],
        ['no health', undefined],
    ])('has none with %s', (_n, health) => {
        expect(pinFor(enemy({ health })).container.querySelector('.enemy-health')).toBeNull();
    });

    it('has none for an NPC', () => {
        const c = pinFor(enemy({ health: { left: 1, full: 9 } }), 'npc').container;
        expect(c.querySelector('.enemy-health')).toBeNull();
    });

    it('says no name and no number to assistive technology; a "?" label keeps nothing of the name', () => {
        const c = pinFor(enemy({ label: '?', health: { left: 3, full: 9 } })).container;
        for (const bar of c.querySelectorAll('.enemy-health')) {
            expect(bar.getAttribute('aria-hidden')).toBe('true');
            expect(bar.textContent).toBe('');
        }
        expect(c.querySelector('.landmark-tag')?.textContent).toBe('?');
        expect(c.innerHTML).not.toContain('Dracula');
    });
});

describe('the bar is readable and above (MAP-302)', () => {
    const rule = (selector: string) => {
        const m = new RegExp(`(?:^|\\n)${selector.replace(/[.[\]]/g, '\\$&')} \\{([^}]*)\\}`).exec(
            css,
        );
        return m?.[1] ?? '';
    };
    const px = (block: string, prop: string) =>
        Number(new RegExp(`(?:^|[\\s;])${prop}:\\s*(\\d+)px`).exec(block)?.[1] ?? 0);
    const z = (selector: string) => Number(/z-index:\s*(\d+)/.exec(rule(selector))?.[1] ?? 0);

    it('is 6 px or more high, 28 px or more wide, and has a dark edge', () => {
        const bar = rule('.enemy-health');
        expect(px(bar, 'height') - 2).toBeGreaterThanOrEqual(6);
        expect(px(bar, 'min-width')).toBeGreaterThanOrEqual(28);
        expect(bar).toMatch(/border:\s*1px solid/);
        expect(bar).not.toMatch(/border:[^;]*var\(--surface\)/);
    });

    it('a pin with a bar sits over the arrow and the group numbers, a boss over both', () => {
        const withBar = z('.map-landmark.has-health-bar');
        expect(withBar).toBeGreaterThan(z('.player-pin'));
        expect(withBar).toBeGreaterThan(z('.map-cluster'));
        expect(z('.map-landmark.is-boss')).toBeGreaterThan(withBar);
    });

    it('marks the pin that has a bar, and a boss', () => {
        const c = pinFor(enemy({ boss: true, health: { left: 3, full: 9 } })).container;
        expect(c.querySelector('button')?.className).toContain('has-health-bar');
        expect(c.querySelector('button')?.className).toContain('is-boss');
        const plain = pinFor(enemy()).container.querySelector('button');
        expect(plain?.className).not.toContain('has-health-bar');
    });
});

describe('no pinned bar (MAP-300)', () => {
    it('a boss in its fight draws no row along the top; the level bar stays', () => {
        const boss: EnemyActor = enemy({ boss: true, health: { left: 300, full: 1200 } });
        const catalogue = packData({
            levelProgress: { toNext: 'next', step: 'step', level: 'lv' },
        }).catalogue;
        const draw = (counters: Record<string, number>) =>
            render(
                underSpoilers(
                    <MapStatusBars
                        p={{
                            catalogue,
                            gameState: state({ counters, enemies: [boss] }),
                        }}
                    />,
                    scopeAt('all'),
                ),
            ).container;
        const c = draw({ next: 320, step: 400, lv: 13 });
        expect(c.querySelector('.boss-bar, .boss-bars')).toBeNull();
        expect(c.querySelector('.level-bar-text')?.textContent).toBe('320 to level 14');
        expect(draw({}).querySelector('.map-status-bars')).toBeNull();
    });
});

function card(enemies: EnemyActor[] | undefined, label = 'Dracula', id = 'e1') {
    const landmark = {
        id,
        label,
        world: [10, 0, 10] as [number, number, number],
        kind: 'enemy' as const,
    };
    const props: SpotPopoverProps = {
        spotCard: {
            payload: { title: label, tier1: 'An enemy.', landmark },
            step2Open: false,
            aiLoading: false,
            aiReply: null,
        },
        setSpotCard: vi.fn(),
        setNoteDraft: vi.fn(),
        noteTitleInputRef: { current: null },
        gameState: state({ enemies }),
        enemies,
        manualDoneForGame: new Set(),
        pinRules: [],
        pinCategories: undefined,
        resolvePin: () => undefined,
        onOpenPin: vi.fn(),
        onAskAiAboutSpot: vi.fn(),
        onContinueNudgeInChat: vi.fn(),
        onDeleteCustomPin: vi.fn(),
        onPlotRouteToLandmark: vi.fn(),
        onTogglePinDone: vi.fn(),
        onTriggerWayfind: vi.fn(),
    };
    const ui = render(<SpotPopover {...props} />);
    const again = (next: EnemyActor[] | undefined) =>
        ui.rerender(<SpotPopover {...props} gameState={state({ enemies: next })} enemies={next} />);
    return { ui, again };
}
const at = (health: EnemyActor['health']): EnemyActor[] => [enemy({ health })];

describe("the bar in a tapped enemy's card (MAP-303)", () => {
    it('shows the bar with the amounts, and follows each new sample while open', () => {
        const { ui, again } = card(at({ left: 10, full: 18 }));
        const meter = () => ui.container.querySelector('[role="meter"]');
        expect(meter()?.getAttribute('aria-valuetext')).toBe('10 / 18');
        expect(ui.container.querySelector('.spot-enemy-amount')?.textContent).toBe('10 / 18');
        expect(parseFloat(fills(ui.container)[0] ?? '')).toBeCloseTo((10 / 18) * 100);
        again(at({ left: 4, full: 18 }));
        expect(ui.container.querySelector('.spot-enemy-amount')?.textContent).toBe('4 / 18');
        expect(parseFloat(fills(ui.container)[0] ?? '')).toBeCloseTo((4 / 18) * 100);
    });

    it('a full enemy has a full bar; one with no full amount, no bar', () => {
        expect(fills(card(at({ left: 18, full: 18 })).ui.container)).toEqual(['100%']);
        expect(card(at({ left: 18 })).ui.container.querySelector('[role="meter"]')).toBeNull();
        expect(card(undefined).ui.container.querySelector('[role="meter"]')).toBeNull();
    });

    it('empties on death, with the card still open', () => {
        const { ui, again } = card(at({ left: 3, full: 18 }));
        again(at({ left: 0, full: 18 }));
        expect(fills(ui.container)).toEqual(['0%']);
        expect(ui.text()).toContain('Defeated');
        again([]);
        expect(fills(ui.container)).toEqual(['0%']);
        expect(ui.text()).toContain('Defeated');
        expect(ui.container.querySelector('.spot-popover')).not.toBeNull();
    });

    it('says it is no longer in sight when it only leaves the room, keeping the last amounts', () => {
        const { ui, again } = card(at({ left: 10, full: 18 }));
        again([]);
        expect(ui.text()).toContain('No longer in sight');
        expect(ui.container.querySelector('.spot-enemy-amount')?.textContent).toBe('10 / 18');
        expect(ui.text()).not.toContain('Defeated');
        again(at({ left: 9, full: 18 }));
        expect(ui.text()).not.toContain('No longer in sight');
    });

    it('is none for a pin that is no enemy, and for another enemy than the one tapped', () => {
        const c = card(at({ left: 1, full: 2 }), 'Dracula', 'someone-else');
        expect(c.ui.container.querySelector('[role="meter"]')).toBeNull();
        const door = pin('d', {});
        expect(door.kind).not.toBe('enemy');
    });
});
