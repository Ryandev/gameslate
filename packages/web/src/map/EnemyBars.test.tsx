import { guardNotNull, type EnemyActor, type SpoilerLevel } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import type { ActorNotes } from '../notes/actorNotes.js';
import { oneLayerMap, packData, state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { VitalsStrip } from '../widgets/VitalsStrip.js';
import { BossBars } from './BossBar.js';
import { MapStatusBars } from './MapStatusBars.js';
import { LiveActorPin } from './MapPins.js';
import { levelProgressFor } from '../levelProgress.js';

/* MAP-120 to MAP-123, ITEMS-55: the bars a live enemy's health and the level counters draw. */

const base = { label: 'Dracula', x: 10, y: 0, z: 10 };
const enemy = (over: Partial<EnemyActor> = {}): EnemyActor => ({ id: 'e1', ...base, ...over });
const first = oneLayerMap([]).layers[0];
guardNotNull(first, 'the fixture map has a layer');
const layer = first;

function pinFor(actor: EnemyActor, kind: 'enemy' | 'npc' = 'enemy') {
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

    it.each<[string, EnemyActor['health']]>([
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

const NOTES: ActorNotes = {
    dracula: { name: 'Dracula', seenWhen: { flag: 'met_dracula' } },
};
const boss = enemy({ boss: true, health: { left: 300, full: 1200 } });

function bossBars(level: SpoilerLevel, flags: Record<string, boolean>, enemies = [boss]) {
    const s = state({ flags });
    return render(
        underSpoilers(
            <BossBars enemies={enemies} notes={NOTES} state={s} namesSafe={false} />,
            scopeAt(level, { state: s }),
        ),
    );
}

describe('the boss bar (MAP-121, MAP-122)', () => {
    it('MAP-121: names the boss and shows its bar and amounts', () => {
        const r = bossBars('all', {});
        expect(r.container.querySelector('.boss-bar-name')?.textContent).toBe('Dracula');
        expect(r.container.querySelector<HTMLElement>('.boss-bar-fill')?.style.width).toBe('25%');
        expect(r.container.querySelector('.boss-bar-amount')?.textContent).toBe('300 / 1200');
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

    it('MAP-122: an unmet boss is "Boss" below Everything, named once met or at Everything', () => {
        const name = (r: ReturnType<typeof bossBars>) =>
            r.container.querySelector('.boss-bar-name')?.textContent;
        expect(name(bossBars('left', { met_dracula: false }))).toBe('Boss');
        expect(name(bossBars('left', { met_dracula: true }))).toBe('Dracula');
        expect(name(bossBars('all', { met_dracula: false }))).toBe('Dracula');
    });

    it('MAP-122: a boss with no facts is named only at Everything', () => {
        const s = state();
        const draw = (level: SpoilerLevel) =>
            render(
                underSpoilers(
                    <BossBars enemies={[boss]} notes={null} state={s} namesSafe={false} />,
                    scopeAt(level, { state: s }),
                ),
            ).container.querySelector('.boss-bar-name')?.textContent;
        expect([draw('left'), draw('all')]).toEqual(['Boss', 'Dracula']);
    });
});

const catalogue = packData({
    levelProgress: { toNext: 'next', step: 'step', level: 'lv' },
}).catalogue;

describe('the level bar (MAP-123, ITEMS-55)', () => {
    it('MAP-123: on the Map, with the amount and the level to come', () => {
        const s = state({ counters: { next: 320, step: 400, lv: 13 } });
        const r = render(<MapStatusBars p={{ catalogue, gameState: s, actorNotes: null }} />);
        expect(r.container.querySelector('.level-bar-text')?.textContent).toBe('320 to level 14');
        expect(r.container.querySelector<HTMLElement>('.level-bar-fill')?.style.width).toBe('20%');
    });

    it('MAP-123: at the cap, text and no bar; the Map draws nothing for a pack naming none', () => {
        const s = state({ counters: { next: 0, step: 400, lv: 99 } });
        const r = render(<MapStatusBars p={{ catalogue, gameState: s, actorNotes: null }} />);
        expect(r.container.querySelector('.level-bar-track')).toBeNull();
        expect(r.container.querySelector('.level-bar-text')?.textContent).toBe(
            'Level 99, top level',
        );
        const none = render(
            <MapStatusBars
                p={{ catalogue: packData().catalogue, gameState: s, actorNotes: null }}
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
                        p={{ catalogue: packData().catalogue, gameState: st, actorNotes: null }}
                    />,
                    scopeAt('all'),
                ),
            ).container.querySelector('.boss-bar');
        expect(draw(s)).not.toBeNull();
        expect(draw(state({ enemies: [enemy({ boss: true })] }))).toBeNull();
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
});
