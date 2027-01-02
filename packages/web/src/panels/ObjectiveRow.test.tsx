import type { CatalogueMission, GameState, ObjectiveMeta } from '@mabelguide/sdk';
import { createEvaluationContext } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { render } from '../testing/render.js';
import { packData, state } from '../testing/fixtures.js';
import { AreaObjectives, MainQuests, ObjectiveRow } from './MissionsPanel.js';
import { SubTabs } from './MissionsSubTabs.js';

const lamp: ObjectiveMeta = { id: 'light', label: 'Light the cave', completedByItems: ['lamp'] };

function renderRow(gameState: GameState, shuffled = false) {
    return render(
        <ObjectiveRow
            obj={lamp}
            gameState={gameState}
            locationTitle="Cave"
            canPinBase
            isPinned={false}
            shuffled={shuffled}
            sendSpotlight={() => undefined}
            askCompanion={() => Promise.resolve()}
        />,
    );
}

/* the row's words, with its marks' spoken labels (Done is a tick) */
const said = (r: { text: () => string; container: HTMLElement }) =>
    [
        r.text(),
        ...[...r.container.querySelectorAll('[role="img"]')].map(m => m.getAttribute('aria-label')),
    ].join(' ');

describe('ObjectiveRow', () => {
    it.each<[string, GameState, string]>([
        ['done by its item', state({ inventory: ['lamp'] }), 'Done'],
        ['open: a pin to chase', state({ inventory: [] }), 'On Map'],
    ])('%s', (_name, gameState, shown) => {
        expect(said(renderRow(gameState))).toContain(shown);
    });

    it("MISSIONS-25: says Not tracked for an objective whose flags aren't streamed", () => {
        const r = render(
            <ObjectiveRow
                obj={{ id: 'exit', label: 'Reach the exit', completedByFlags: ['e1m1.finished'] }}
                gameState={state({ flags: {} })}
                locationTitle="E1M1"
                canPinBase
                isPinned={false}
                shuffled={false}
                sendSpotlight={() => undefined}
                askCompanion={() => Promise.resolve()}
            />,
        );
        expect(r.spoken()).toContain('[Not tracked]');
        expect(r.text()).not.toContain('On Map');
    });

    it.each([
        ['Secret 3 of 4', true, '3', 'Secret'],
        ['Secret 3 of 4', false, undefined, 'Secret 3 of 4'],
        ['2. Locate the hangar', true, '2', 'Locate the hangar'],
        ['2. Locate the hangar', false, undefined, '2. Locate the hangar'],
        ['Collect 2 of 5 hearts', true, undefined, 'Collect 2 of 5 hearts'],
    ])('MAP-512, MAP-515: "%s", with a pin here: %s', (label, canPinBase, number, words) => {
        const r = render(
            <ObjectiveRow
                obj={{ ...lamp, label }}
                gameState={state({ inventory: [] })}
                locationTitle="Cave"
                canPinBase={canPinBase}
                isPinned={false}
                shuffled={false}
                sendSpotlight={() => undefined}
                askCompanion={() => Promise.resolve()}
            />,
        );
        expect(r.container.querySelector('.number-square')?.textContent).toBe(number);
        expect(r.container.querySelector('.goal-item-main > span')?.textContent).toBe(words);
        /* heard, with what is hidden from a screen reader gone: the whole label, its number once */
        for (const hidden of r.container.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
        expect(r.spoken()).toBe(`${label}${canPinBase ? 'On Map' : 'Ask Guide'}`);
    });

    it("MISSIONS-28: shows an objective's detail under its label, and nothing without one", () => {
        const row = (detail?: string) =>
            render(
                <ObjectiveRow
                    obj={{ ...lamp, ...(detail ? { detail } : {}) }}
                    gameState={state({ inventory: [] })}
                    locationTitle="Cave"
                    canPinBase
                    isPinned={false}
                    shuffled={false}
                    sendSpotlight={() => undefined}
                    askCompanion={() => Promise.resolve()}
                />,
            );
        const withDetail = row('The lamp is in the chest by the well.');
        expect(withDetail.container.querySelector('.goal-item-detail')?.textContent).toBe(
            'The lamp is in the chest by the well.',
        );
        expect(row().container.querySelector('.goal-item-detail')).toBeNull();
    });

    /* fail-loud: unknown is not false. An unread inventory can't say the item isn't held */
    it("says Not tracked, not Active or On Map, while the inventory isn't read", () => {
        const { inventory: _read, ...unread } = state();
        const r = renderRow(unread);
        expect(r.spoken()).toContain('[Not tracked]');
        expect(r.text()).not.toMatch(/not tracked/i);
        expect(r.text()).not.toContain('On Map');
        expect(r.text()).not.toContain('Active');
    });

    /* Regression: in a shuffled run (or one not known to be plain) an objective its item decides
     * showed Active with a pin to chase, though holding or lacking the item proves nothing */
    it.each([
        ['not held', state({ inventory: [] })],
        ['held', state({ inventory: ['lamp'] })],
    ])('says Not tracked where items may be shuffled, the item %s', (_name, gameState) => {
        const r = renderRow(gameState, true);
        expect(r.spoken()).toContain('[Not tracked]');
        expect(r.text()).not.toMatch(/not tracked/i);
        expect(r.text()).not.toContain('On Map');
    });

    it('shows what the game reports where items may be shuffled', () => {
        const r = renderRow(state({ inventory: [], objectives: { light: 'complete' } }), true);
        expect(r.container.querySelector('.guide-mark.is-done')?.getAttribute('aria-label')).toBe(
            'Done',
        );
    });
});

describe('Missions sub-tabs', () => {
    const renderTabs = (sideEmpty: boolean) =>
        render(<SubTabs subTab="main" onChange={() => undefined} sideEmpty={sideEmpty} />);

    it('MISSIONS-10: shows Main and Side Quests only when Side Quests has something', () => {
        expect(renderTabs(true).container.querySelectorAll('[role="tab"]')).toHaveLength(0);
        expect(
            [...renderTabs(false).container.querySelectorAll('[role="tab"]')].map(
                t => t.textContent,
            ),
        ).toEqual(['Main Quests', 'Side Quests']);
    });
});

describe('an open objective', () => {
    it('MISSIONS-09: has no word, the missing tick says it (Not tracked and Failed keep theirs)', () => {
        const r = render(
            <ObjectiveRow
                obj={lamp}
                gameState={state({ inventory: [] })}
                locationTitle="Cave"
                canPinBase={false}
                isPinned={false}
                shuffled={false}
                sendSpotlight={() => undefined}
                askCompanion={() => Promise.resolve()}
            />,
        );
        expect(r.text()).not.toContain('Active');
        expect(r.container.querySelector('.goal-open-tag')).toBeNull();
    });
});

describe('the area objectives card', () => {
    it('MISSIONS-13: names neither the place nor the game: the page heading already does', () => {
        const r = render(
            <AreaObjectives
                pack={undefined}
                gameState={state()}
                locationTitle="Star Fox 64"
                activeObjectives={[]}
                spotlight={null}
                activeTrail={null}
                pinnableObjectiveIds={new Set()}
                sendSpotlight={() => undefined}
                askCompanion={() => Promise.resolve()}
            />,
        );
        expect(r.text()).not.toContain('Star Fox 64');
        expect(r.text()).toContain('No objectives here yet');
    });

    it('counts what it lists in its corner', () => {
        const r = render(
            <AreaObjectives
                pack={undefined}
                gameState={state({ inventory: ['lamp'] })}
                locationTitle="Cave"
                activeObjectives={[lamp]}
                spotlight={null}
                activeTrail={null}
                pinnableObjectiveIds={new Set()}
                sendSpotlight={() => undefined}
                askCompanion={() => Promise.resolve()}
            />,
        );
        expect(r.text()).toContain('1/1');
    });
});

describe('Main Quests without a walkthrough', () => {
    const missions: CatalogueMission[] = [
        { id: 'escort', title: 'Escort the convoy', group: 'main', done: { flag: 'escort' } },
        { id: 'scout', title: 'Scout the ridge', group: 'main', done: { flag: 'scout' } },
    ];
    const show = (hideFinishedChapters: boolean) => {
        const gameState = state({ flags: { escort: true, scout: false } });
        const pack = packData({ missions });
        const props = {
            pack,
            gameState,
            ctx: createEvaluationContext(pack.catalogue, gameState),
            options: { hideFinishedChapters },
            timelines: [],
            locationTitle: 'Greece',
            activeObjectives: [],
            spotlight: null,
            activeTrail: null,
            pinnableObjectiveIds: new Set<string>(),
            sendSpotlight: () => undefined,
            askCompanion: () => Promise.resolve(),
            onAsk: () => undefined,
        };
        return render(<MainQuests {...(props as unknown as Parameters<typeof MainQuests>[0])} />);
    };

    it('MISSIONS-15: "Hide finished chapters" hides the completed main quests instead', () => {
        expect(show(false).text()).toContain('Escort the convoy');
        const hidden = show(true).text();
        expect(hidden).not.toContain('Escort the convoy');
        expect(hidden).toContain('Scout the ridge');
    });
});
