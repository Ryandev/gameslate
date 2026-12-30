import type { ReferenceSection } from '@mabelguide/sdk';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GuideContext } from '../prompt/guide-context.js';
import { render } from '../testing/render.js';
import { ReferenceSections } from './ReferenceSections.js';

const section: ReferenceSection = {
    id: 'story',
    title: 'Story so far',
    entries: [
        { id: 'a', title: 'Part one', notes: ['It began.'] },
        { id: 'b', title: 'Part two', notes: ['It went on.'] },
    ],
};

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

const css = readFileSync(join(import.meta.dirname, '../styles.css'), 'utf8');

describe('Ref sections draw one entry per row', () => {
    it('QUEST-19: a non-slot section draws its entries in the one-column list', () => {
        const r = render(
            <ReferenceSections
                sections={[section]}
                state={null}
                ctx={{}}
                isOpen={() => true}
                onToggle={() => undefined}
                guide={guide}
            />,
        );
        const list = r.container.querySelector('.mm-song-list');
        expect(list?.classList.contains('ref-rows')).toBe(true);
        expect(list?.children.length).toBe(2);
    });

    it('QUEST-19: the one-column list gives the grid a single full-width track', () => {
        const rule = /\.mm-song-list\.ref-rows\s*\{([^}]*)\}/.exec(css);
        expect(rule?.[1]).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)/);
    });
});
