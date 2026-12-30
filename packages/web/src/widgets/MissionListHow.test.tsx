import type { CatalogueMission, SpoilerLevel } from '@mabelguide/sdk';
import { createEvaluationContext } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { packData, state } from '../testing/fixtures.js';
import { stubGuide } from '../testing/guide.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { MissionList, TimelineList } from './MissionList.js';

const noop = () => undefined;

/* a side quest as a pack writes it: a place, what it needs, its reward, and how to do it */
const sakon: CatalogueMission = {
    id: 'sakon',
    title: "Stop Sakon's theft",
    group: 'side',
    done: { flag: 'sakon_done' },
    where: 'North Clock Town',
    needsText: 'Mask of Truth',
    reward: 'Bomber’s Notebook',
    detail: 'Be in North Clock Town before 12:20 AM, then slash Sakon as he runs off.',
};

const HOW = 'Be in North Clock Town before 12:20 AM';

function drawMissions(
    level: SpoilerLevel,
    over: {
        reveals?: string[];
        flags?: Record<string, boolean>;
        onReveal?: (k: string) => void;
        mission?: CatalogueMission;
        group?: 'main' | 'side';
    },
) {
    const s = state({ flags: { ...over.flags } });
    const catalogue = packData({ missions: [over.mission ?? sakon] }).catalogue;
    return render(
        underSpoilers(
            <MissionList
                missions={catalogue.missions}
                group={over.group ?? 'side'}
                state={s}
                ctx={createEvaluationContext(catalogue, s)}
                hideDone={false}
                onAsk={noop}
                guide={stubGuide()}
            />,
            scopeAt(level, { state: s, reveals: over.reveals ?? [] }),
            over.onReveal,
        ),
    );
}

const timelineEntry = {
    id: 'anju',
    title: 'Anju and Kafei',
    when: 'Day 1, 6:00 PM',
    status: 'now' as const,
    where: 'Laundry Pool',
    needsText: 'Room Key',
    reward: 'Letter to Kafei',
    detail: 'Give the letter to Kafei before midnight.',
};

function drawTimeline(
    level: SpoilerLevel,
    over: {
        reveals?: string[];
        status?: 'now' | 'done';
        onReveal?: (k: string) => void;
        entry?: Partial<typeof timelineEntry>;
    } = {},
) {
    return render(
        underSpoilers(
            <TimelineList
                timeline={{
                    id: 't',
                    title: 'Bombers',
                    entries: [{ ...timelineEntry, status: over.status ?? 'now', ...over.entry }],
                }}
                onAsk={noop}
            />,
            scopeAt(level, { reveals: over.reveals ?? [] }),
            over.onReveal,
        ),
    );
}

/* a main mission as a pack without a walkthrough writes it: plain facts, no method (made up) */
const cup: CatalogueMission = {
    id: 'cup',
    title: 'Flower Cup',
    group: 'main',
    done: { flag: 'cup_done' },
    detail: 'Tracks: Luigi Raceway, Moo Moo Farm, Koopa Troopa Beach, Kalimari Desert.',
};
const FACTS = 'Luigi Raceway, Moo Moo Farm';

describe('SPOILERS-83: a main mission’s detail is drawn at once', () => {
    it.each(['left', 'found', 'all'] as const)(
        'SPOILERS-83: at %s the detail of a main mission with no Where, Needs or Reward is drawn, with no Show how or Hint',
        level => {
            const r = drawMissions(level, { mission: cup, group: 'main' });
            expect(r.text()).toContain(FACTS);
            expect(r.button('Show how')).toBeUndefined();
            expect(r.button('Hint')).toBeUndefined();
        },
    );

    it('SPOILERS-83: with a Where line too the detail is drawn after it, and a side quest beside it still waits', () => {
        const withWhere = { ...cup, where: 'Mushroom Cup' };
        const main = drawMissions('left', { mission: withWhere, group: 'main' });
        expect(main.text()).toContain('Mushroom Cup');
        expect(main.text()).toContain(FACTS);
        expect(main.button('Show how')).toBeUndefined();
        const side = drawMissions('left', { mission: { ...withWhere, group: 'side' } });
        expect(side.text()).not.toContain(FACTS);
        expect(side.button('Show how')).toBeDefined();
    });

    it('SPOILERS-81, SPOILERS-83: a side quest with only a detail keeps it behind Show how', () => {
        const r = drawMissions('left', {
            mission: { ...cup, id: 'plain', group: 'side', detail: 'Slash Sakon as he runs off.' },
        });
        expect(r.text()).not.toContain('Slash Sakon');
        expect(r.button('Show how')).toBeDefined();
    });
});

describe('SPOILERS-81: a side quest keeps its detail behind Show how', () => {
    it('SPOILERS-81: at "Where to go next" the quest says where, needs and reward; the detail waits', () => {
        const r = drawMissions('left', {});
        expect(r.text()).toContain('North Clock Town');
        expect(r.text()).toContain('Mask of Truth');
        expect(r.text()).toContain('Bomber’s Notebook');
        expect(r.text()).not.toContain(HOW);
        expect(r.button('Show how')).toBeDefined();
    });

    it('SPOILERS-78, SPOILERS-81: Show how asks for the reveal how:detail:<quest id>', () => {
        const heard: string[] = [];
        const r = drawMissions('left', { onReveal: k => heard.push(k) });
        r.click(r.button('Show how'));
        expect(heard).toEqual(['how:detail:sakon']);
    });

    it('SPOILERS-81: once remembered the detail is drawn with no button; another key opens nothing', () => {
        const open = drawMissions('left', { reveals: ['how:detail:sakon'] });
        expect(open.text()).toContain(HOW);
        expect(open.button('Show how')).toBeUndefined();
        const other = drawMissions('left', { reveals: ['how:sakon'] });
        expect(other.text()).not.toContain(HOW);
    });

    it('SPOILERS-81: "Only what I\'ve found" has Hint, for this visit; Everything has neither', () => {
        const found = drawMissions('found', {});
        expect(found.text()).not.toContain(HOW);
        expect(found.button('Show how')).toBeUndefined();
        found.click(found.button('Hint'));
        expect(found.text()).toContain(HOW);
        const all = drawMissions('all', {});
        expect(all.text()).toContain(HOW);
        expect(all.button('Show how')).toBeUndefined();
        expect(all.button('Hint')).toBeUndefined();
    });

    it('SPOILERS-81: a done quest has nothing left to spoil, so its detail is drawn', () => {
        const r = drawMissions('left', { flags: { sakon_done: true } });
        expect(r.text()).toContain(HOW);
        expect(r.button('Show how')).toBeUndefined();
    });

    it('SPOILERS-81: a quest with no detail has no Show how', () => {
        const r = drawMissions('left', { mission: { ...sakon, detail: undefined } });
        expect(r.button('Show how')).toBeUndefined();
    });
});

describe('SPOILERS-81: a timeline entry keeps its detail behind Show how', () => {
    it('SPOILERS-81: where, needs, reward and the time stay; the detail waits', () => {
        const r = drawTimeline('left');
        for (const word of ['Laundry Pool', 'Room Key', 'Letter to Kafei', 'Day 1, 6:00 PM'])
            expect(r.text()).toContain(word);
        expect(r.text()).not.toContain('Give the letter');
        expect(r.button('Show how')).toBeDefined();
    });

    it('SPOILERS-78, SPOILERS-81: Show how asks for how:detail:<entry id>, and a remembered one is open', () => {
        const heard: string[] = [];
        const r = drawTimeline('left', { onReveal: k => heard.push(k) });
        r.click(r.button('Show how'));
        expect(heard).toEqual(['how:detail:anju']);
        const open = drawTimeline('left', { reveals: ['how:detail:anju'] });
        expect(open.text()).toContain('Give the letter');
        expect(open.button('Show how')).toBeUndefined();
    });

    it('SPOILERS-81: an entry with no facts keeps its time and holds the detail the same', () => {
        const r = drawTimeline('left', {
            entry: { where: undefined, needsText: undefined, reward: undefined },
        });
        expect(r.text()).toContain('Day 1, 6:00 PM');
        expect(r.text()).not.toContain('Give the letter');
        expect(r.button('Show how')).toBeDefined();
    });

    it('SPOILERS-81: a done entry and Everything draw the detail with no button', () => {
        expect(drawTimeline('left', { status: 'done' }).text()).toContain('Give the letter');
        const all = drawTimeline('all');
        expect(all.text()).toContain('Give the letter');
        expect(all.button('Show how')).toBeUndefined();
    });
});
