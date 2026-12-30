import { describe, expect, it } from 'vitest';
import type { PackData, SpoilerLevel } from '@mabelguide/sdk';
import { ReferencePanel } from '../panels/ReferencePanel.js';
import { packData, state } from '../testing/fixtures.js';
import { stubGuide } from '../testing/guide.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';

/* REFMAN-46: a manual section that holds itself back with its own revealWhen */

const pack = (): PackData =>
    packData({
        reference: [
            { id: 'lore', title: 'Lore', entries: [{ id: 'a', title: 'Long ago' }] },
            { id: 'late', title: 'Late', entries: [{ id: 'b', title: 'The twist' }] },
        ],
        manual: {
            sections: [
                { id: 'story', title: 'Story', kind: 'story', ref: 'lore' },
                {
                    id: 'secret',
                    title: 'Secrets',
                    kind: 'people',
                    ref: 'late',
                    revealWhen: { flag: 'seen' },
                },
            ],
        },
    });

function panel(level: SpoilerLevel, gameState: ReturnType<typeof state> | null) {
    return render(
        underSpoilers(
            <ReferencePanel
                titleStrip={null}
                openPanelOptions={null}
                setOpenPanelOptions={() => undefined}
                pack={pack()}
                packLoading={false}
                gameState={gameState}
                refOpen={{}}
                onToggleSection={() => undefined}
                guide={stubGuide()}
                actorNotes={null}
                actorPictureSrc={() => null}
            />,
            scopeAt(level, { state: gameState }),
        ),
    );
}

const bar = (r: ReturnType<typeof panel>) =>
    [...r.container.querySelectorAll('.ref-bar-entry')].map(e => e.textContent);

describe('a manual section with revealWhen (REFMAN-46)', () => {
    it('REFMAN-46: unmet, it is nowhere in the markup: not in the bar, not its title', () => {
        const r = panel('left', state({ flags: { seen: false } }));
        expect(bar(r)).toEqual(['Story']);
        expect(r.container.innerHTML).not.toContain('Secrets');
        expect(r.container.innerHTML).not.toContain('twist');
    });

    it('REFMAN-46: unknown counts as unmet', () => {
        expect(bar(panel('left', null))).toEqual(['Story']);
    });

    it('REFMAN-46: met, it is in the bar', () => {
        expect(bar(panel('left', state({ flags: { seen: true } })))).toEqual(['Story', 'Secrets']);
    });

    it('REFMAN-46: the level that shows everything shows it unmet', () => {
        expect(bar(panel('all', state({ flags: { seen: false } })))).toEqual(['Story', 'Secrets']);
        expect(bar(panel('all', null))).toEqual(['Story', 'Secrets']);
    });
});
