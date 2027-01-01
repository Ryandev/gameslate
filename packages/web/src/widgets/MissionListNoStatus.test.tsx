import { describe, expect, it } from 'vitest';
import { render } from '../testing/render.js';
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

    it('draws an entry with a status as before', () => {
        const row = draw(entries, false).querySelectorAll('.goal-item')[1];
        expect(row?.querySelector('.bomber-badge')?.textContent).toBe('done');
        expect(row?.classList.contains('is-done')).toBe(true);
        expect(row?.querySelector('.bomber-ask-btn')).toBeNull();
    });
});
