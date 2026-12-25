import { guardNotNull, type EnemyActor, type PlacedActor, type SpoilerLevel } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { oneLayerMap, packData, state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { VitalsStrip } from '../widgets/VitalsStrip.js';
import { BossBars } from './BossBar.js';
import { MapStatusBars } from './MapStatusBars.js';
import { LiveActorPin } from './MapPins.js';
import { MapTopBar } from './MapChrome.js';
import { levelProgressFor } from '../levelProgress.js';

/* MAP-120 to MAP-123, ITEMS-55: the bars a live enemy's health and the level counters draw. */

const base = { label: 'Dracula', x: 10, y: 0, z: 10 };
const enemy = (over: Partial<PlacedActor> = {}): PlacedActor => ({ id: 'e1', ...base, ...over });
const first = oneLayerMap([]).layers[0];
guardNotNull(first, 'the fixture map has a layer');
const layer = first;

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
const barOf = (c: HTMLElement) => c.querySelector<HTMLElement>('.enemy-health-fill');

describe('the bar under a hurt enemy (MAP-120)', () => {
    it('is filled by left / full for a hurt enemy', () => {
        expect(
            barOf(pinFor(enemy({ health: { left: 30, full: 120 } })).container)?.style.width,
        ).toBe('25%');
    });

    it.each<[string, PlacedActor['health']]>([
        ['at full health', { left: 120, full: 120 }],
        ['with no full amount', { left: 30 }],
        ['with no health', undefined],
    ])('has none %s', (_n, health) => {
        expect(barOf(pinFor(enemy({ health })).container)).toBeNull();
    });

    it('is drawn for an enemy, not an NPC', () => {
        expect(barOf(pinFor(enemy({ health: { left: 1, full: 9 } }), 'npc').container)).toBeNull();
    });
});

const boss = enemy({ boss: true, health: { left: 300, full: 1200 } });

function bossBars(
    level: SpoilerLevel,
    flags: Record<string, boolean>,
    enemies: EnemyActor[] = [boss],
) {
    const s = state({ flags });
    return render(underSpoilers(<BossBars enemies={enemies} />, scopeAt(level, { state: s })));
}

describe('the boss bar (MAP-121, MAP-122)', () => {
    it('MAP-121: names the boss and shows its bar and amounts', () => {
        const r = bossBars('all', {});
        expect(r.container.querySelector('.boss-bar-name')?.textContent).toBe('Dracula');
        expect(r.container.querySelector<HTMLElement>('.boss-bar-fill')?.style.width).toBe('25%');
        expect(r.container.querySelector('.boss-bar-amount')?.textContent).toBe('300 / 1,200');
    });

    it('MAP-231: a boss with no position has its named bar', () => {
        const floating: EnemyActor = {
            id: 'b',
            label: 'Dracula',
            boss: true,
            health: { left: 300, full: 1200 },
        };
        const r = bossBars('all', {}, [floating]);
        expect(r.container.querySelector('.boss-bar-name')?.textContent).toBe('Dracula');
        expect(r.container.querySelector<HTMLElement>('.boss-bar-fill')?.style.width).toBe('25%');
    });

    it('MAP-121: amounts of 1,000 or more read with a thousands separator', () => {
        const big = enemy({ boss: true, health: { left: 8450, full: 12000 } });
        const r = bossBars('all', {}, [big]);
        expect(r.container.querySelector('.boss-bar-amount')?.textContent).toBe('8,450 / 12,000');
        const lone = bossBars('all', {}, [enemy({ boss: true, health: { left: 8450 } })]);
        expect(lone.container.querySelector('.boss-bar-amount')?.textContent).toBe('8,450');
    });

    it("MAP-130: a boss is one row, name then bar then amount, in the bar's own box", () => {
        const r = bossBars('all', {}, [
            boss,
            enemy({ id: 'e2', label: 'Slogra', boss: true, health: { left: 5, full: 9 } }),
        ]);
        const rows = [...r.container.querySelectorAll('.boss-bar')];
        expect(rows).toHaveLength(2);
        for (const row of rows)
            expect([...row.children].map(c => c.className)).toEqual([
                'boss-bar-name',
                'boss-bar-track',
                'boss-bar-amount',
            ]);
    });

    it('MAP-121: with no full amount, the amount as text and no fill', () => {
        const r = bossBars('all', {}, [enemy({ boss: true, health: { left: 7 } })]);
        expect(r.container.querySelector('.boss-bar-fill')).toBeNull();
        expect(r.container.querySelector('.boss-bar-amount')?.textContent).toBe('7');
    });

    it('MAP-121: none for a boss with no health or an enemy that is no boss', () => {
        expect(
            bossBars('all', {}, [enemy({ boss: true })]).container.querySelector('.boss-bar'),
        ).toBeNull();
        expect(
            bossBars('all', {}, [enemy({ health: { left: 1, full: 2 } })]).container.querySelector(
                '.boss-bar',
            ),
        ).toBeNull();
    });

    it('MAP-122: the bar names the boss as the pack labels it, at every spoiler level', () => {
        const name = (r: ReturnType<typeof bossBars>) =>
            r.container.querySelector('.boss-bar-name')?.textContent;
        expect(name(bossBars('left', { met_dracula: false }))).toBe('Dracula');
        expect(name(bossBars('found', {}))).toBe('Dracula');
        const unnamed = enemy({ label: 'Enemy', boss: true, health: { left: 1, full: 2 } });
        expect(name(bossBars('left', {}, [unnamed]))).toBe('Enemy');
    });
});

const catalogue = packData({
    levelProgress: { toNext: 'next', step: 'step', level: 'lv' },
}).catalogue;

describe('the level bar (MAP-123, ITEMS-55)', () => {
    it('MAP-123: on the Map, with the amount and the level to come', () => {
        const s = state({ counters: { next: 320, step: 400, lv: 13 } });
        const r = render(
            <MapStatusBars
                p={{ catalogue, gameState: s, actorNotes: null, mapConfig: oneLayerMap([]) }}
            />,
        );
        expect(r.container.querySelector('.level-bar-text')?.textContent).toBe('320 to level 14');
        expect(r.container.querySelector<HTMLElement>('.level-bar-fill')?.style.width).toBe('20%');
    });

    it('MAP-123: at the cap (step not reported), text and no bar; the Map draws nothing for a pack naming none', () => {
        const s = state({ counters: { next: 0, lv: 99 } });
        const r = render(
            <MapStatusBars
                p={{ catalogue, gameState: s, actorNotes: null, mapConfig: oneLayerMap([]) }}
            />,
        );
        expect(r.container.querySelector('.level-bar-track')).toBeNull();
        expect(r.container.querySelector('.level-bar-text')?.textContent).toBe(
            'Level 99, top level',
        );
        const none = render(
            <MapStatusBars
                p={{
                    catalogue: packData().catalogue,
                    gameState: s,
                    actorNotes: null,
                    mapConfig: oneLayerMap([]),
                }}
            />,
        );
        expect(none.container.innerHTML).toBe('');
    });

    it('MAP-121: the Map draws a live boss bar, none while no boss has health', () => {
        const s = state({ enemies: [boss] });
        const draw = (st: typeof s) =>
            render(
                underSpoilers(
                    <MapStatusBars
                        p={{
                            catalogue: packData().catalogue,
                            gameState: st,
                            actorNotes: null,
                            mapConfig: oneLayerMap([]),
                        }}
                    />,
                    scopeAt('all'),
                ),
            ).container.querySelector('.boss-bar');
        expect(draw(s)).not.toBeNull();
        expect(draw(state({ enemies: [enemy({ boss: true })] }))).toBeNull();
    });

    it('MAP-130: the status bars sit in the top bar, after the area name, not over it', () => {
        const s = state({ counters: { next: 320, step: 400, lv: 13 }, enemies: [boss] });
        const r = render(
            underSpoilers(
                <MapTopBar
                    floors={[]}
                    activeFloorId="a"
                    onSelectFloor={() => undefined}
                    noteActive={false}
                    onNote={() => undefined}
                    nudgeActive={false}
                    onNudge={() => undefined}
                    place={{ title: 'Outer Wall' }}
                    optionsOpen={false}
                    onToggleOptions={() => undefined}
                >
                    <MapStatusBars
                        p={{
                            catalogue,
                            gameState: s,
                            actorNotes: null,
                            mapConfig: oneLayerMap([]),
                        }}
                    />
                </MapTopBar>,
                scopeAt('all'),
            ),
        );
        const bar = r.container.querySelector('.map-bar-top');
        const kids = [...(bar?.children ?? [])].map(c => c.className);
        expect(kids.at(-1)).toBe('map-status-bars');
        expect(bar?.querySelector('.map-place-caption')).not.toBeNull();
    });

    it('ITEMS-55: the vitals strip carries it after the meters', () => {
        const s = state({ counters: { next: 5, lv: 2 } });
        const r = render(
            <VitalsStrip
                vitals={[{ role: 'health', label: 'Health', pct: 50 }]}
                levelProgress={levelProgressFor(catalogue, s)}
            />,
        );
        const kids = [...r.container.querySelectorAll('.vitals-strip > *')].map(e => e.className);
        expect(kids.at(-1)).toContain('level-bar');
        expect(r.container.querySelector('.level-bar-text')?.textContent).toBe('5 to level 3');
    });

    it('ITEMS-55: a strip holding the level bar may wrap; one without it is as it was', () => {
        const s = state({ counters: { next: 5, lv: 2 } });
        const withBar = render(
            <VitalsStrip vitals={[]} levelProgress={levelProgressFor(catalogue, s)} />,
        );
        expect(withBar.container.querySelector('.vitals-strip')?.className).toContain('has-level');
        const without = render(<VitalsStrip vitals={[{ role: 'health', label: 'H', pct: 1 }]} />);
        expect(without.container.querySelector('.vitals-strip')?.className).not.toContain(
            'has-level',
        );
    });
});
