import { describe, expect, it } from 'vitest';
import type { TimelineView } from '@mabelguide/sdk';
import { createEvaluationContext } from '@mabelguide/sdk';
import { render } from '../testing/render.js';
import { packData, state } from '../testing/fixtures.js';
import { stubGuide } from '../testing/guide.js';
import { TimelineList } from './MissionList.js';

const noop = () => undefined;

describe('MISSIONS-77: a timeline entry with no status', () => {
    const entries = [
        { id: 'a', title: 'Lost to fire', when: '0, 3', ask: 'What is this?' },
        { id: 'b', title: 'Level B', when: 'w', status: 'done' as const },
    ];
    const draw = (list: typeof entries, hideDone: boolean) =>
        render(
            <TimelineList
                timeline={{ id: 't', title: 'High Scores', entries: list }}
                onAsk={noop}
                hideDone={hideDone}
            />,
        ).container;

    it('is drawn plain: no pill, not dimmed, and keeps Ask Guide', () => {
        const row = draw(entries, false).querySelectorAll('.goal-item')[0];
        expect(row?.textContent).toContain('Lost to fire');
        expect(row?.querySelector('.bomber-badge')).toBeNull();
        expect(row?.classList.contains('is-done')).toBe(false);
        expect(row?.querySelector('.bomber-ask-btn')).not.toBeNull();
    });

    it('is never hidden by "hide completed", while a done one beside it is', () => {
        const rows = draw(entries, true).querySelectorAll('.goal-item');
        expect(rows).toHaveLength(1);
        expect(rows[0]?.textContent).toContain('Lost to fire');
    });

    it('keeps the heading of a list of only such entries when hiding', () => {
        expect(draw(entries.slice(0, 1), true).querySelector('.sec-kicker')).not.toBeNull();
    });

    const one = (over: Partial<TimelineView['entries'][number]>, hideDone = false) =>
        render(
            <TimelineList
                timeline={{
                    id: 't',
                    title: 'Levels',
                    entries: [{ id: 'e', title: 'Level B', when: '12/20', ...over }],
                }}
                onAsk={noop}
                hideDone={hideDone}
                guide={stubGuide({ otherArea: () => () => undefined })}
                state={state({})}
                ctx={createEvaluationContext(packData({}).catalogue, state({}))}
            />,
        ).container;

    it('has no box at its right with nothing in it', () => {
        expect(one({}).querySelector('.goal-item-right')).toBeNull();
    });

    /* what each status draws and does; the entry with none keeps what an open one has */
    it.each([
        [undefined, null, { dimmed: false, hidden: false, asks: true, shows: true }],
        ['done', 'done is-done-pill', { dimmed: true, hidden: true, asks: false, shows: false }],
        [
            'partial',
            'More to get is-soon-pill',
            { dimmed: false, hidden: false, asks: true, shows: true },
        ],
        ['now', 'now is-live-pill', { dimmed: false, hidden: false, asks: true, shows: true }],
        ['soon', 'soon is-soon-pill', { dimmed: false, hidden: false, asks: true, shows: true }],
        ['later', 'later is-muted-pill', { dimmed: false, hidden: false, asks: true, shows: true }],
        [
            'missed',
            'missed is-muted-pill',
            { dimmed: false, hidden: false, asks: true, shows: false },
        ],
    ] as const)('draws the status %s as %s', (status, pill, does) => {
        const row = one({
            status,
            ask: 'And then?',
            pins: [{ pinId: 'gate', locationId: 'inn' }],
        });
        const badge = row.querySelector('.goal-item-right > .bomber-badge');
        const drawn =
            badge && `${badge.textContent} ${badge.className.replace('bomber-badge ', '')}`;
        expect(drawn).toBe(pill);
        expect({
            dimmed: row.querySelector('.goal-item')?.classList.contains('is-done'),
            hidden: one({ status }, true).querySelector('.goal-item') === null,
            asks: row.querySelector('.bomber-ask-btn') !== null,
            shows: row.textContent?.includes('Show on map'),
        }).toEqual(does);
    });
});
