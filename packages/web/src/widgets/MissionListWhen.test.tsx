import { createEvaluationContext, type CatalogueMission } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { packData, state } from '../testing/fixtures.js';
import { stubGuide } from '../testing/guide.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { MissionList } from './MissionList.js';

/*
 * MISSIONS-41: a mission whose `when` reads unmet is not on the Missions page at all, so it is not
 * hinted at either: at "Only what I've found" it is not counted among those kept back, and a
 * section holding only it is not drawn. A mission locked by its availableWhen still is counted.
 * Every name is made up.
 */

const quest = (id: string, over: Partial<CatalogueMission> = {}): CatalogueMission => ({
    id,
    title: `Quest ${id}`,
    group: 'main',
    section: 'Harbour',
    done: { flag: `${id}_done` },
    ask: `How do I do ${id}?`,
    ...over,
});

function show(missions: CatalogueMission[], flags: Record<string, boolean>) {
    const s = state({ flags });
    const catalogue = packData({ missions }).catalogue;
    const r = render(
        underSpoilers(
            <MissionList
                missions={catalogue.missions}
                group="main"
                state={s}
                ctx={createEvaluationContext(catalogue, s)}
                hideDone={false}
                onAsk={() => undefined}
                guide={stubGuide()}
            />,
            scopeAt('found', { catalogue, state: s }),
        ),
    );
    return {
        sections: r.container.querySelectorAll('.goal-section').length,
        notes: [...r.container.querySelectorAll('.goal-ahead-note')].map(n => n.textContent ?? ''),
        text: r.container.textContent ?? '',
    };
}

describe('MISSIONS-41: a mission its `when` hides is not hinted at', () => {
    const hidden = quest('h', { when: { flag: 'setting_on' } });

    it('is not counted as kept back, and leaves no section of its own', () => {
        const r = show([hidden], { setting_on: false });
        expect(r.sections).toBe(0);
        expect(r.notes).toEqual([]);
    });

    it('is not counted beside one the player has not reached', () => {
        const flags = { setting_on: false, a_done: false };
        const r = show([hidden, quest('a')], flags);
        expect(r.notes).toEqual(show([quest('a')], flags).notes);
        expect(r.text).not.toContain('Quest h');
    });

    it('still counts one an availableWhen locks, and draws a quest whose when holds', () => {
        const locked = quest('l', { availableWhen: { flag: 'open_l' } });
        const flags = { setting_on: false, open_l: false };
        const open = show([hidden, locked], flags);
        expect(open.notes).toHaveLength(1);
        expect(open.notes).toEqual(show([locked], flags).notes);
        const shown = show([hidden], { setting_on: true });
        expect(shown.sections).toBe(1);
    });
});
