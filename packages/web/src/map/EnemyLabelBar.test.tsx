import {
    guardNotNull,
    type EnemyActor,
    type PlacedActor,
    type SpoilerLevel,
} from '@mabelguide/sdk';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { cellMap, oneLayerMap, packData, pin, state } from '../testing/fixtures.js';
import { makePinKey } from '../ai/llm.js';
import { useGameGaveHealth } from '../hooks/useGameGaveHealth.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { LiveActorPin } from './MapPins.js';
import { drawOrder } from './enemyHealth.js';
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

    it('only the bar is over the arrow and the group numbers: the pin stays at its level', () => {
        expect(z('.map-landmark.kind-enemy')).toBe(3);
        expect(z('.map-landmark.has-health-bar')).toBe(0);
        expect(z('.enemy-bar-layer')).toBeGreaterThan(z('.player-pin'));
        expect(z('.enemy-bar-layer')).toBeGreaterThan(z('.map-cluster'));
    });

    it('the bar over the arrow is its own element, after the pin, that shows when the name is hidden', () => {
        const c = pinFor(enemy({ health: { left: 3, full: 9 } })).container;
        const layer = c.querySelector('.enemy-bar-layer');
        expect(layer?.previousElementSibling?.tagName).toBe('BUTTON');
        expect(layer?.querySelector('.enemy-health')).not.toBeNull();
        expect(c.querySelector('button .enemy-health.is-under-pin')).toBeNull();
        expect(css).toMatch(/\+ \.enemy-bar-layer/);
    });

    const lum = (hex: string) => {
        const [r = 0, g = 0, b = 0] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
        const f = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const ratio = (a: string, b: string) => {
        const [hi = 0, lo = 0] = [lum(a), lum(b)].sort((x, y) => y - x);
        return (hi + 0.05) / (lo + 0.05);
    };
    const prop = (name: string) =>
        new RegExp(`${name}:\\s*(#[0-9a-f]{6})`, 'i').exec(rule('.enemy-health'))?.[1] ?? '#ffffff';

    it('the empty part is dark, and the filled parts hold 3:1 against it, a full bar the quieter', () => {
        const [empty, hurt, full] = [prop('--bar-empty'), prop('--bar-hurt'), prop('--bar-full')];
        expect(lum(empty)).toBeLessThan(0.02);
        expect(ratio(hurt, empty)).toBeGreaterThanOrEqual(3);
        expect(ratio(full, empty)).toBeGreaterThanOrEqual(3);
        expect(lum(full)).toBeLessThan(lum(hurt));
        expect(rule('.enemy-health')).toMatch(/background:\s*var\(--bar-empty\)/);
        expect(css).toMatch(/\.enemy-health\.is-full \.enemy-health-fill \{[^}]*var\(--bar-full\)/);
        expect(ratio(prop('--bar-halo'), empty)).toBeGreaterThanOrEqual(3);
    });

    it('marks a full bar, so it can be drawn quieter than a hurt one', () => {
        const at = (left: number) =>
            pinFor(enemy({ health: { left, full: 9 } })).container.querySelector('.enemy-health')
                ?.className;
        expect(at(9)).toContain('is-full');
        expect(at(8)).not.toContain('is-full');
    });

    it('MAP-306: a hurt enemy is drawn over unhurt ones, a boss over both', () => {
        const full = enemy({ id: 'f', health: { left: 9, full: 9 } });
        const none = enemy({ id: 'n' });
        const hurt = enemy({ id: 'h', health: { left: 1, full: 9 } });
        const boss = enemy({ id: 'b', boss: true, health: { left: 9, full: 9 } });
        expect(drawOrder([hurt, boss, full, none]).map(e => e.id)).toEqual(['f', 'n', 'h', 'b']);
        expect(drawOrder([boss, full, hurt, none]).map(e => e.id)).toEqual(['f', 'n', 'h', 'b']);
    });

    it('a boss over the rest by drawing order, never by a class of its own (no leak under a "?")', () => {
        const hurt = enemy({ id: 'h', health: { left: 1, full: 9 } });
        const boss = enemy({ id: 'b', boss: true, health: { left: 1, full: 9 } });
        const plain = enemy({ id: 'p' });
        expect(drawOrder([boss, hurt, plain]).map(e => e.id)).toEqual(['p', 'h', 'b']);
        expect(drawOrder([hurt, plain, boss]).map(e => e.id)).toEqual(['p', 'h', 'b']);
        /* a boss's own pin (MAP-364) has `is-boss-ring`; a live actor never gets a boss class */
        expect(css).not.toMatch(/is-live-enemy[^{]*is-boss|is-boss[^{]*is-live-enemy/);
        expect(css).not.toMatch(/enemy-bar[^{]*is-boss|is-boss[^{]*enemy-bar/);
    });

    it('marks the pin that has a bar, never a boss: a "?" boss reads as any "?" with a bar', () => {
        const classes = (over: Partial<PlacedActor>) =>
            pinFor(
                enemy({ label: '?', health: { left: 3, full: 9 }, ...over }),
            ).container.querySelector('button')?.className;
        expect(classes({ boss: true })).toContain('has-health-bar');
        expect(classes({ boss: true })).toBe(classes({}));
        /* a named boss is drawn as one (MAP-374); only a "?" must read as any "?" */
        expect(
            pinFor(enemy({ label: '?', boss: true })).container.querySelector('.landmark-token')
                ?.className,
        ).toBe(pinFor(enemy({ label: '?' })).container.querySelector('.landmark-token')?.className);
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
                            mapOptions: { showLevelBar: true },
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

const cells = cellMap([], ['a', 'b']);
let games = 0;

/* the Map panel's part: the game's health is learned from the state it is given (MAP-376) */
function WithHealth({ gameId, props }: { gameId: string; props: SpotPopoverProps }) {
    const givesHealth = useGameGaveHealth(gameId, props.gameState);
    return (
        <SpotPopover
            {...props}
            enemyBars={props.enemyBars ? { ...props.enemyBars, givesHealth } : undefined}
        />
    );
}

function card(
    enemies: EnemyActor[] | undefined,
    opts: {
        label?: string;
        id?: string;
        level?: SpoilerLevel;
        bars?: boolean;
        game?: string;
        done?: boolean;
    } = {},
) {
    /* a game of its own each call, so what one card learns of a game does not reach the next */
    const game = opts.game ?? `game-${++games}`;
    const { label = 'Dracula', id = 'e1', level = 'all', bars = true } = opts;
    const landmark = {
        id,
        label,
        world: [10, 0, 10] as [number, number, number],
        kind: 'enemy' as const,
    };
    const flags = { a: true, b: false };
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
        gameState: state({ enemies, flags }),
        enemyBars: bars ? { layers: cells.layers, givesHealth: false } : undefined,
        manualDoneForGame: new Set(opts.done ? [makePinKey(state().locationId, id)] : []),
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
    const draw = (next: EnemyActor[] | undefined, tapped: string = label) => {
        const gameState = state({ enemies: next, flags });
        const spotCard = {
            ...props.spotCard,
            payload: { ...props.spotCard.payload, landmark: { ...landmark, label: tapped } },
        };
        return underSpoilers(
            <WithHealth gameId={game} props={{ ...props, spotCard, gameState }} />,
            scopeAt(level, { state: gameState }),
        );
    };
    const ui = render(draw(enemies));
    const again = (next: EnemyActor[] | undefined, tapped?: string) =>
        ui.rerender(draw(next, tapped));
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

    it('says it was defeated or out of sight when it is gone with no reading of 0, keeping the last amounts', () => {
        const { ui, again } = card(at({ left: 10, full: 18 }));
        again([]);
        expect(ui.text()).toContain('Defeated or out of sight');
        expect(ui.container.querySelector('.spot-enemy-amount')?.textContent).toBe('10 / 18');
        expect(ui.text()).not.toMatch(/Defeated(?! or)/);
    });

    it('says only Defeated for a reading of 0', () => {
        const { ui, again } = card(at({ left: 0, full: 18 }));
        again([]);
        expect(ui.text()).toContain('Defeated');
        expect(ui.text()).not.toContain('out of sight');
    });

    it('follows nothing more once its enemy has left: the id coming back shows the old reading', () => {
        const { ui, again } = card(at({ left: 10, full: 18 }));
        again([]);
        again(at({ left: 24, full: 24 }));
        expect(ui.container.querySelector('.spot-enemy-amount')?.textContent).toBe('10 / 18');
        expect(ui.text()).toContain('Defeated or out of sight');
    });

    it('follows nothing more when the id comes back with another name', () => {
        const { ui, again } = card(at({ left: 10, full: 18 }));
        again([enemy({ label: 'Zombie', health: { left: 24, full: 24 } })]);
        expect(ui.container.querySelector('.spot-enemy-amount')?.textContent).toBe('10 / 18');
        expect(ui.text()).not.toContain('24 / 24');
        expect(ui.text()).toContain('Defeated or out of sight');
    });

    it('is none for a pin that is no enemy, and for another enemy than the one tapped', () => {
        const c = card(at({ left: 1, full: 2 }), { id: 'someone-else' });
        expect(c.ui.container.querySelector('[role="meter"]')).toBeNull();
        const door = pin('d', {});
        expect(door.kind).not.toBe('enemy');
    });

    it('MAP-303: an enemy the level holds back (MAP-151) has no bar in its card, even one already open', () => {
        const inB = (health: EnemyActor['health']) => [enemy({ cell: 'b', health })];
        const full = { left: 18, full: 18 };
        expect(
            card(inB(full), { level: 'found' }).ui.container.querySelector('[role="meter"]'),
        ).toBeNull();
        const { ui, again } = card([enemy({ cell: 'a', health: full })], { level: 'found' });
        expect(ui.container.querySelector('[role="meter"]')).not.toBeNull();
        again(inB(full));
        expect(ui.text()).not.toContain('18 / 18');
        expect(ui.text()).not.toContain('out of sight');
    });

    it('MAP-303: a hurt enemy of a hidden cell is met, so it has its bar', () => {
        const hurt = [enemy({ cell: 'b', health: { left: 5, full: 18 } })];
        expect(card(hurt, { level: 'found' }).ui.text()).toContain('5 / 18');
    });

    it('MAP-303: a "?" enemy has its bar and no numbers, no amount in the markup', () => {
        const ui = card([enemy({ label: '?', health: { left: 10, full: 18 } })], { label: '?' }).ui;
        expect(fills(ui.container)).toHaveLength(1);
        expect(ui.container.querySelector('.spot-enemy-amount')).toBeNull();
        expect(ui.container.innerHTML).not.toMatch(/10 \/ 18|aria-valuenow|aria-valuetext/);
    });

    it('MAP-303: the meter says the amounts as read, unclamped', () => {
        const meter = card(at({ left: 25, full: 18 })).ui.container.querySelector('[role="meter"]');
        expect(meter?.getAttribute('aria-valuenow')).toBe('25');
        expect(meter?.getAttribute('aria-valuetext')).toBe('25 / 18');
    });
});

const LINE = "Its health shows once you're near it";
const elsewhere = (): EnemyActor[] => [
    enemy({ id: 'other', label: 'Zombie', health: { left: 5, full: 5 } }),
];

describe("the card of an enemy that isn't live says why (MAP-344, MAP-345, MAP-346)", () => {
    it('MAP-344: a pin with no live enemy, in a game that gives health, says the line', () => {
        const { ui } = card(elsewhere());
        expect(ui.text()).toContain(LINE);
        expect(ui.container.querySelector('[role="meter"]')).toBeNull();
    });

    it('MAP-345: nothing is said when no live enemy carries health, or none is live at all', () => {
        expect(card([enemy({ id: 'other', label: 'Zombie' })]).ui.text()).not.toContain(LINE);
        expect(card([]).ui.text()).not.toContain(LINE);
        expect(card(undefined).ui.text()).not.toContain(LINE);
    });

    it('MAP-345: a live enemy whose health the game does not give says nothing', () => {
        const live = [enemy({}), ...elsewhere()];
        expect(card(live).ui.text()).not.toContain(LINE);
    });

    it('MAP-345: an enemy the level holds back says nothing', () => {
        const held = [enemy({ cell: 'b', health: { left: 5, full: 5 } })];
        expect(card(held, { level: 'found' }).ui.text()).not.toContain(LINE);
    });

    it('MAP-346: when the enemy becomes live the bar takes the line place', () => {
        const { ui, again } = card(elsewhere());
        again([...elsewhere(), enemy({ health: { left: 10, full: 18 } })]);
        expect(ui.text()).not.toContain(LINE);
        expect(ui.container.querySelector('.spot-enemy-amount')?.textContent).toBe('10 / 18');
    });

    it('MAP-346: an enemy that was live and left says it was out of sight, not the line', () => {
        const { ui, again } = card(at({ left: 10, full: 18 }));
        again(elsewhere());
        expect(ui.text()).toContain('Defeated or out of sight');
        expect(ui.text()).not.toContain(LINE);
        expect(ui.container.querySelector('.spot-enemy-bar.is-away')).toBeNull();
        expect(ui.container.querySelector('.spot-enemy-bar.is-gone')).not.toBeNull();
    });

    it('MAP-346: an enemy that was never live is not out of sight, it says the line', () => {
        const { ui } = card(elsewhere());
        expect(ui.text()).not.toContain('Defeated or out of sight');
        expect(ui.container.querySelector('.spot-enemy-bar.is-gone')).toBeNull();
    });

    it('MAP-345: a live enemy with the pin id under another name says no line and no bar', () => {
        const renamed = [enemy({ label: '?', health: { left: 5, full: 9 } })];
        const { ui } = card(renamed);
        expect(ui.text()).not.toContain(LINE);
        expect(ui.container.querySelector('[role="meter"]')).toBeNull();
        expect(ui.container.querySelector('.spot-enemy-bar')).toBeNull();
    });

    it('MAP-346: tapping another pin with the same id (another name) starts afresh', () => {
        const { ui, again } = card(at({ left: 10, full: 18 }));
        again(elsewhere(), 'Zombie');
        expect(ui.text()).toContain(LINE);
        expect(ui.text()).not.toContain('10 / 18');
        expect(ui.text()).not.toContain('out of sight');
    });

    it('MAP-345: with Health bars off the line is not drawn', () => {
        const { ui } = card(elsewhere(), { bars: false });
        expect(ui.text()).not.toContain(LINE);
        expect(ui.container.querySelector('.spot-enemy-bar')).toBeNull();
    });

    it('MAP-344: once an enemy of the game has given health, the line stays for the game when none is in the state', () => {
        const { ui, again } = card(elsewhere(), { game: 'kept' });
        expect(ui.text()).toContain(LINE);
        again([]);
        expect(ui.text()).toContain(LINE);
        again(undefined);
        expect(ui.text()).toContain(LINE);
    });

    it('MAP-344: another card of the same game, in a room with no enemies, says it too', () => {
        card(elsewhere(), { game: 'same' });
        expect(card([], { game: 'same' }).ui.text()).toContain(LINE);
    });

    it('MAP-345: what one game learned is not said of another', () => {
        card(elsewhere(), { game: 'one' });
        expect(card([], { game: 'two' }).ui.text()).not.toContain(LINE);
    });

    it('MAP-345: a pin that is done (the player ticked it) and not live says nothing, it never will have a bar', () => {
        const { ui } = card(elsewhere(), { done: true });
        expect(ui.text()).not.toContain(LINE);
        expect(ui.container.querySelector('.spot-enemy-bar')).toBeNull();
    });
});
