import { SEQUENCE_WORDS } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { render } from '../testing/render.js';
import { Sequence } from './EntryDetails.js';

/* PADREF-44: every word a pad row's sequence may hold is an arrow, none printed as text. */

describe('PADREF-44: the motion words are arrows', () => {
    it('draws each word the sdk allows as one badge with no text', () => {
        for (const word of SEQUENCE_WORDS) {
            const r = render(<Sequence steps={[word]} />);
            expect(r.container.querySelectorAll('.oca-note').length, word).toBe(1);
            expect(r.container.textContent?.replace(/\s/g, ''), word).toBe(word === 'a' ? 'A' : '');
        }
    });

    it('names the six facing words for a screen reader, each differently, and turns them', () => {
        const words = ['forward', 'back', 'up-forward', 'down-forward', 'up-back', 'down-back'];
        const r = render(<Sequence steps={words} />);
        const names = [...r.container.querySelectorAll('.oca-note')].map(n =>
            n.getAttribute('aria-label'),
        );
        expect(new Set(names).size).toBe(6);
        expect(names[0]).toBe('Forward');
        const turns = [...r.container.querySelectorAll('svg')].map(s => s.style.transform);
        expect(new Set(turns).size).toBe(6);
    });

    it('still prints a word it has no arrow for, as a spell does', () => {
        const r = render(<Sequence steps={['charge']} />);
        expect(r.container.textContent).toBe('charge');
    });
});

describe('PADREF-71: one set of arrows', () => {
    it('draws up, down, left and right as the same tailed arrow as the other six', () => {
        for (const word of ['up', 'down', 'left', 'right', 'forward', 'up-back']) {
            const r = render(<Sequence steps={[word]} />);
            expect(r.container.querySelector('svg path'), word).not.toBeNull();
            expect(r.container.querySelector('svg polygon'), word).toBeNull();
        }
    });

    it('turns up and down opposite ways, and left and right too', () => {
        const turn = (w: string) =>
            render(<Sequence steps={[w]} />).container.querySelector('svg')?.style.transform;
        expect(new Set(['up', 'down', 'left', 'right'].map(turn)).size).toBe(4);
    });
});
