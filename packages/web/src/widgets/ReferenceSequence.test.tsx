import type { ReferenceSection } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { stubGuide } from '../testing/guide.js';
import { state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { ReferenceSections } from './ReferenceSections.js';

/* QUEST-96: a row with a summary draws its `sequence`, closed and open, as a row without one does. */

const spells: ReferenceSection = {
    id: 'spells',
    title: 'Spells & Button Inputs',
    entries: [
        {
            id: 'fire',
            title: 'Hellfire',
            summary: 'A fireball in three parts.',
            sequence: ['down', 'right', 'a'],
            notes: ['Learned in the keep.'],
        },
        {
            id: 'plain',
            title: 'Plain spell',
            summary: 'No inputs.',
            notes: ['A note.'],
        },
        { id: 'bare', title: 'Bare spell', sequence: ['up', 'a'] },
    ],
};

function draw() {
    return render(
        <ReferenceSections
            sections={[spells]}
            state={state()}
            ctx={{}}
            isOpen={() => true}
            onToggle={() => undefined}
            guide={stubGuide()}
        />,
    );
}
const rowOf = (r: ReturnType<typeof draw>, title: string) =>
    [...r.container.querySelectorAll('.guide-entry, .mm-song-card')].find(e =>
        e.textContent?.includes(title),
    );
const motion = (row: Element | undefined) =>
    row?.querySelectorAll('[aria-label="sequence"] > *').length ?? 0;

describe('a row with a summary draws its motion (QUEST-96)', () => {
    it('QUEST-96: the motion shows beside the summary while the row is closed', () => {
        const r = draw();
        const row = rowOf(r, 'Hellfire');
        expect(motion(row)).toBe(3);
        expect(row?.textContent).toContain('A fireball in three parts.');
        expect(row?.textContent).not.toContain('Learned in the keep.');
    });

    it('QUEST-96: opened, the motion is still drawn once, with the notes', () => {
        const r = draw();
        r.click(r.button(/Hellfire/));
        const row = rowOf(r, 'Hellfire');
        expect(row?.textContent).toContain('Learned in the keep.');
        expect(row?.querySelectorAll('[aria-label="sequence"]')).toHaveLength(1);
        expect(motion(row)).toBe(3);
    });

    it('QUEST-96: the motion is not inside the button that opens the row, as a block', () => {
        const head = draw().container.querySelector('.guide-entry-head');
        expect(head?.querySelector('div')).toBeNull();
    });

    it('QUEST-96: a row with a summary and no sequence, and one with a sequence and no summary, are as before', () => {
        const r = draw();
        expect(motion(rowOf(r, 'Plain spell'))).toBe(0);
        expect(motion(rowOf(r, 'Bare spell'))).toBe(2);
    });
});
