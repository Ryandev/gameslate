import type { ReferenceSection } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import type { GuideContext } from '../prompt/guide-context.js';
import { state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { ReferenceSections } from './ReferenceSections.js';
import { Sequence } from './EntryDetails.js';

/* PADREF-96: a song's notes name the four arrows as the C buttons; a direction stays "Up" elsewhere. */

const notes = ['up', 'down', 'left', 'right', 'a'];
const song = (extra: object) => ({ id: 's', title: 'Song', sequence: notes, ...extra });
const section = (slots: boolean, entry: object): ReferenceSection => ({
    id: 'songs',
    title: 'Songs',
    ...(slots ? { slots: { columns: 3 } } : {}),
    entries: [song(entry)],
});

const guide: GuideContext = {
    iconFor: () => null,
    iconSrc: () => null,
    itemLabel: id => id,
    pinHere: () => null,
    routeTo: () => undefined,
    locationName: () => undefined,
    isHere: () => false,
    ask: () => undefined,
    keyNames: [],
};

const renderSection = (s: ReferenceSection) =>
    render(
        <ReferenceSections
            sections={[s]}
            state={state({ inventory: ['s'] })}
            ctx={{}}
            isOpen={() => true}
            onToggle={() => undefined}
            guide={guide}
        />,
    );

const names = (c: HTMLElement) =>
    [...c.querySelectorAll('.oca-note')].map(n => n.getAttribute('aria-label') ?? n.textContent);
const titles = (c: HTMLElement) =>
    [...c.querySelectorAll('.oca-note')].map(n => n.getAttribute('title'));
const C_NAMES = ['C-Up', 'C-Down', 'C-Left', 'C-Right'];

describe('PADREF-96: a song names its arrows as C buttons', () => {
    it('on a song card with no summary', () => {
        const r = renderSection(section(false, {}));
        expect(names(r.container)).toEqual([...C_NAMES, 'A']);
        expect(titles(r.container)).toEqual([...C_NAMES, 'A Button']);
    });

    it('on a song row with a summary', () => {
        const r = renderSection(section(false, { summary: 'Opens crests.' }));
        expect(names(r.container)).toEqual([...C_NAMES, 'A']);
    });

    it('in an opened slot', () => {
        const r = renderSection(section(true, { item: 's' }));
        const slot = r.container.querySelector<HTMLElement>('.mm-mask-slot');
        expect(slot).not.toBeNull();
        r.click(slot ?? undefined);
        const detail = r.container.querySelector<HTMLElement>('.mm-mask-detail');
        expect(detail).not.toBeNull();
        expect(names(detail ?? r.container)).toEqual([...C_NAMES, 'A']);
    });

    it('keeps the plain directions for a move or a pad row (the Sequence by default)', () => {
        const r = render(<Sequence steps={notes} />);
        expect(names(r.container)).toEqual(['Up', 'Down', 'Left', 'Right', 'A']);
    });
});
