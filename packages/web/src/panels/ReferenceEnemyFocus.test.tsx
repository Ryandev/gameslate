import { describe, expect, it, vi } from 'vitest';
import type { ActorFilter, PackData } from '@mabelguide/sdk';
import type { ActorNotes } from '../notes/actorNotes.js';
import { packData, state } from '../testing/fixtures.js';
import { stubGuide } from '../testing/guide.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { ReferencePanel } from './ReferencePanel.js';

/* ITEMS-94: a name in an item's "Dropped by" line opens that enemy in the pack's enemy list */
const NOTES: ActorNotes = {
    bat: { name: 'Bat', hp: 2, seenWhen: { flag: 'bat' }, filters: { area: ['temple'] } },
    ghoul: { name: 'Ghoul', hp: 9, seenWhen: { flag: 'ghoul' }, filters: { area: ['crypt'] } },
};
/* an Area chip that starts on where the player is (QUEST-23): the player stands in the temple */
const AREA: ActorFilter = {
    id: 'area',
    label: 'Area',
    startsOnHere: true,
    choices: [
        { id: 'temple', label: 'Temple', locationId: 'temple' },
        { id: 'crypt', label: 'Crypt', locationId: 'crypt' },
    ],
};
const base = {
    actorNotes: {
        file: 'e.json',
        reference: { id: 'enemies', title: 'Enemies', filters: [AREA] },
    },
};
const plain: PackData = packData(base);
const manual: PackData = packData({
    ...base,
    manual: { sections: [{ id: 'enemies', title: 'Enemies', kind: 'bestiary', ref: 'enemies' }] },
});

function panel(
    pack: PackData,
    focus: { key: string; seq: number } | null,
    refOpen: Record<string, boolean>,
    fns = { onToggleSection: vi.fn(), onEnemyApplied: vi.fn() },
) {
    const { onToggleSection, onEnemyApplied } = fns;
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
                onEnemyApplied={onEnemyApplied}
            />,
            scopeAt('all', { state: gameState }),
        );
    const r = render(ui(focus));
    return { r, ui, onToggleSection, onEnemyApplied };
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

    it('ITEMS-94: the ask is handed back once applied, in the list and in a manual, so a later visit to Ref forces nothing', () => {
        for (const pack of [plain, manual]) {
            const { onEnemyApplied, onToggleSection } = panel(pack, { key: 'bat', seq: 1 }, {});
            expect(onEnemyApplied).toHaveBeenCalledTimes(1);
            /* the page then drops the ask, and Ref is drawn again: nothing is forced */
            const again = panel(pack, null, { 'game:enemies': true });
            expect(again.onEnemyApplied).not.toHaveBeenCalled();
            expect(again.onToggleSection).not.toHaveBeenCalled();
            expect(openOnes(again.r)).toEqual([]);
            expect(onToggleSection.mock.calls.length).toBeLessThanOrEqual(1);
        }
    });
});

describe('ITEMS-97: a name asks for the enemy whatever area the player is in', () => {
    const held = (r: ReturnType<typeof render>) =>
        [...r.container.querySelectorAll('[aria-pressed="true"]')].map(e => e.textContent);

    it('ITEMS-97: an enemy only in another area than the player\'s is open and in view, with "All" held', () => {
        const { r } = panel(plain, { key: 'ghoul', seq: 1 }, { 'game:enemies': true });
        expect(openOnes(r)).toEqual(['Ghoul']);
        expect(held(r)).toEqual(['All']);
        expect(r.container.querySelector('.actor-none')).toBeNull();
    });

    it("ITEMS-97: with no ask the list starts on the player's own area, as it did", () => {
        const { r } = panel(plain, null, { 'game:enemies': true });
        expect(held(r)).toEqual(['Temple']);
    });
});
