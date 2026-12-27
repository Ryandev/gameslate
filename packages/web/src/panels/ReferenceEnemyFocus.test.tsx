import { describe, expect, it, vi } from 'vitest';
import type { PackData } from '@gameslate/sdk';
import type { ActorNotes } from '../notes/actorNotes.js';
import { packData, state } from '../testing/fixtures.js';
import { stubGuide } from '../testing/guide.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { ReferencePanel } from './ReferencePanel.js';

/* ITEMS-94: a name in an item's "Dropped by" line opens that enemy in the pack's enemy list */
const NOTES: ActorNotes = {
    bat: { name: 'Bat', hp: 2, seenWhen: { flag: 'bat' } },
    ghoul: { name: 'Ghoul', hp: 9, seenWhen: { flag: 'ghoul' } },
};
const base = { actorNotes: { file: 'e.json', reference: { id: 'enemies', title: 'Enemies' } } };
const plain: PackData = packData(base);
const manual: PackData = packData({
    ...base,
    manual: { sections: [{ id: 'enemies', title: 'Enemies', kind: 'bestiary', ref: 'enemies' }] },
});

function panel(
    pack: PackData,
    focus: { key: string; seq: number } | null,
    refOpen: Record<string, boolean>,
    onToggleSection = vi.fn(),
) {
    const gameState = state({ flags: { bat: true, ghoul: true } });
    const ui = (f: typeof focus) =>
        underSpoilers(
            <ReferencePanel
                titleStrip={null}
                openPanelOptions={null}
                setOpenPanelOptions={() => undefined}
                pack={pack}
                packLoading={false}
                gameState={gameState}
                refOpen={refOpen}
                onToggleSection={onToggleSection}
                guide={stubGuide({})}
                actorNotes={NOTES}
                actorPictureSrc={() => null}
                enemyFocus={f}
            />,
            scopeAt('all', { state: gameState }),
        );
    const r = render(ui(focus));
    return { r, ui, onToggleSection };
}
const openOnes = (r: ReturnType<typeof render>) =>
    [...r.container.querySelectorAll('.actor-entry.is-open .guide-entry-title')].map(
        e => e.textContent,
    );

describe('ITEMS-94: Ref opens the enemy a name asked for', () => {
    it('ITEMS-94: the enemy list opens at that enemy, and a second ask opens it again after it was closed', () => {
        const { r, ui } = panel(plain, { key: 'ghoul', seq: 1 }, { 'game:enemies': true });
        expect(openOnes(r)).toEqual(['Ghoul']);
        r.click(
            r.container.querySelector<HTMLElement>('.actor-entry.is-open .guide-entry-head') ??
                undefined,
        );
        expect(openOnes(r)).toEqual([]);
        r.rerender(ui({ key: 'ghoul', seq: 2 }));
        expect(openOnes(r)).toEqual(['Ghoul']);
    });

    it('ITEMS-94: a closed enemy list is opened first', () => {
        const { onToggleSection } = panel(plain, { key: 'bat', seq: 1 }, {});
        expect(onToggleSection).toHaveBeenCalledWith('game:enemies', false);
    });

    it('ITEMS-94: with no ask nothing is opened', () => {
        const { r, onToggleSection } = panel(plain, null, { 'game:enemies': true });
        expect(openOnes(r)).toEqual([]);
        expect(onToggleSection).not.toHaveBeenCalled();
    });

    it('ITEMS-94: in a manual the bestiary page comes to the front with that enemy open', () => {
        const { r } = panel(manual, { key: 'bat', seq: 1 }, {});
        expect(r.container.querySelector('.ref-page-heading')?.textContent).toBe('Enemies');
        expect(openOnes(r)).toEqual(['Bat']);
    });
});
