import { ReferenceEntrySchema, ReferenceSectionSchema, type ReferenceEntry } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { render } from '../testing/render.js';
import { PadPanel } from './PadPanel.js';

/* Six small leftovers from the first review of #605 (ticket #753). */

const entry = (id: string, rows: object[], extra: object = {}): ReferenceEntry =>
    ReferenceEntrySchema.parse({ id, title: `Title ${id}`, rows, ...extra });
const row = (label: string, buttons: string[], extra: object = {}) => ({
    label,
    detail: `${label} in full`,
    buttons,
    ...extra,
});
const padOf = (entries: ReferenceEntry[]) =>
    ReferenceSectionSchema.parse({ id: 'play', title: 'How to Play', pad: 'n64', entries }).pad;
const WIDE = 820;

describe('PADREF-91: a withheld set takes only its own moves with it', () => {
    it('draws the shared moves on the section pad when the one set with its own pad is held back', () => {
        const shared = entry('moves', [row('Jump', ['A'])]);
        const own = entry('night', [row('Claw', ['Cross'])], { pad: 'ps' });
        const entries = [shared, own];
        const r = render(
            <PadPanel
                pad={padOf(entries)}
                entries={entries}
                view={e => (e.id === 'night' ? 'withheld' : 'shown')}
                needName={() => null}
                width={WIDE}
            />,
        );
        expect(r.container.querySelector('[data-label="A"]')?.textContent).toContain('Jump');
        expect(r.container.innerHTML).not.toContain('Claw');
        /* the withheld set leaves no switch behind */
        expect(r.container.querySelector('.pad-switch')).toBeNull();
    });
});
