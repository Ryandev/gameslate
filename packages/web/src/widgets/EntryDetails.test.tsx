import type {
    CatalogueMission,
    CollectibleEntry,
    ReferenceEntry,
    ReferenceSection,
    TimelineEntry,
} from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { createEvaluationContext } from '@mabelguide/sdk';
import { packData, state } from '../testing/fixtures.js';
import { stubGuide } from '../testing/guide.js';
import { render } from '../testing/render.js';
import { ChecklistSheet } from './ChecklistSheet.js';
import { InventoryLayouts } from './InventoryLayouts.js';
import { MissionList, TimelineList } from './MissionList.js';
import { ReferenceSections } from './ReferenceSections.js';

const noop = () => undefined;
const guide = stubGuide({ itemLabel: id => (id === 'bombs' ? 'Bombs' : id) });

/* given out of order, so a detail drawing fields as the entry lists them fails */
const SKULLS: ReferenceEntry = {
    id: 'skulls',
    title: 'Gold Skulltulas',
    summary: '100 hidden spiders.',
    notes: ['Each one leaves a token.'],
    reward: [
        { count: 10, text: 'A bigger wallet' },
        { count: 20, text: 'Stone of Agony' },
    ],
    needs: ['bombs'],
    needsText: 'A weapon that reaches.',
    where: 'Out at night.',
};

/* Ref: an entry with a summary, opened by a tap */
function openRef(entry: ReferenceEntry) {
    const section: ReferenceSection = { id: 'secrets', title: 'Secrets', entries: [entry] };
    const r = render(
        <ReferenceSections
            sections={[section]}
            state={state({ inventory: [] })}
            ctx={{}}
            isOpen={() => true}
            onToggle={noop}
            guide={guide}
        />,
    );
    r.click(r.container.querySelector<HTMLElement>('.guide-entry-head') ?? undefined);
    const body = r.container.querySelector('.guide-entry-body');
    if (!body) throw new Error('the entry did not open');
    return body;
}

/* Inventory: an item's slot, tapped */
function openItem(entry: Omit<ReferenceEntry, 'item'>) {
    const catalogue = packData({
        items: [
            { id: 'hook', label: 'Hook' },
            { id: 'bombs', label: 'Bombs' },
        ],
        inventoryLayouts: [
            { kind: 'slotGrid', id: 'g', title: 'Items', columns: 3, slots: ['hook'] },
        ],
        itemGuide: [{ ...entry, item: 'hook' }],
    }).catalogue;
    const r = render(
        <InventoryLayouts
            catalogue={catalogue}
            state={state({ inventory: [] })}
            iconUrl={() => null}
            onAsk={noop}
            onOpenCounter={noop}
            guide={guide}
            checklistSets={new Set()}
            hideFound={false}
        />,
    );
    r.click(r.container.querySelector<HTMLElement>('.mm-mask-slot') ?? undefined);
    const detail = r.container.querySelector('.mm-mask-detail');
    if (!detail) throw new Error('the item did not open');
    return detail;
}

/* Missions → Side Quests: a pack's timeline with one entry */
function timelineEntry(entry: Omit<TimelineEntry, 'status' | 'when'>) {
    const r = render(
        <TimelineList
            timeline={{
                id: 't',
                title: 'Notebook',
                entries: [{ when: 'Day 1, 10:00', status: 'now', ...entry }],
            }}
            onAsk={noop}
        />,
    );
    const row = r.container.querySelector('.goal-item');
    if (!row) throw new Error('no timeline entry drawn');
    return row;
}

/* Missions → Main: a pack's one mission, open */
function missionRow(mission: Omit<CatalogueMission, 'group' | 'done'>) {
    const s = state({ flags: {} });
    const catalogue = packData({
        missions: [{ group: 'main', done: { flag: 'm_done' }, ...mission }],
    }).catalogue;
    const r = render(
        <MissionList
            missions={catalogue.missions}
            group="main"
            state={s}
            ctx={createEvaluationContext(catalogue, s)}
            hideDone={false}
            onAsk={noop}
            guide={stubGuide()}
        />,
    );
    const row = r.container.querySelector('.goal-item');
    if (!row) throw new Error('no mission drawn');
    return row;
}

const lines = (el: Element) =>
    [...el.querySelectorAll('.facts > dt')].map(dt => [
        dt.textContent,
        dt.nextElementSibling?.textContent,
    ]);
const tiers = (el: Element) =>
    [...el.querySelectorAll('.fact.is-reward li')].map(li => li.textContent);

describe('QUEST-07: a Ref entry opens to labelled Where, Needs and Reward lines, then its notes', () => {
    it('labels each fact, in the one order, the needs text before the items', () => {
        expect(lines(openRef(SKULLS))).toEqual([
            ['Where', 'Out at night.'],
            ['Needs', 'A weapon that reaches.Bombs'],
            ['Reward', '10 · A bigger wallet20 · Stone of Agony'],
        ]);
    });

    it('puts the remaining notes below the lines', () => {
        const body = openRef(SKULLS);
        expect(body.querySelector('.facts ~ .mm-song-effect')?.textContent).toBe(
            'Each one leaves a token.',
        );
    });

    it('draws no line, and no placeholder, for a fact the pack leaves out', () => {
        const body = openRef({
            ...SKULLS,
            where: undefined,
            needs: undefined,
            needsText: undefined,
        });
        expect(lines(body).map(([l]) => l)).toEqual(['Reward']);
        const bare = openRef({
            id: 'b',
            title: 'Bare',
            summary: 'Nothing else.',
            notes: ['A note.'],
        });
        expect(bare.querySelector('.facts')).toBeNull();
    });
});

describe('ITEMS-35: a reward in tiers', () => {
    it('is one line a tier, the count first', () => {
        const body = openRef(SKULLS);
        expect(tiers(body)).toEqual(['10 · A bigger wallet', '20 · Stone of Agony']);
        expect([...body.querySelectorAll('.fact-tier-count')].map(c => c.textContent)).toEqual([
            '10',
            '20',
        ]);
    });

    it('is a sentence on the Reward line when the pack gives one', () => {
        const body = openRef({ ...SKULLS, reward: 'A bigger quiver' });
        expect(lines(body)[2]).toEqual(['Reward', 'A bigger quiver']);
        expect(body.querySelector('.fact-tiers')).toBeNull();
    });
});

describe("ITEMS-34: an item's details lead with labelled lines, then what it's for", () => {
    const HOOK = {
        id: 'g_hook',
        title: 'Hook',
        uses: ['Swing across gaps'],
        needs: ['bombs'],
        where: 'Dragon Roost Cavern.',
    };

    it('draws Where and Needs on their lines, then the uses as bullets', () => {
        const detail = openItem(HOOK);
        expect(lines(detail)).toEqual([
            ['Where', 'Dragon Roost Cavern.'],
            ['Needs', 'Bombs'],
        ]);
        expect(detail.querySelector('.facts ~ .entry-uses li')?.textContent).toBe(
            'Swing across gaps',
        );
        /* Needs is labelled once, by the line, never again by its items */
        expect(detail.querySelector('.guide-needs-lbl')).toBeNull();
    });

    it('draws a pack still on the older fields, a where sentence alone, as a labelled Where line', () => {
        const detail = openItem({
            id: 'g_hook',
            title: 'Hook',
            where: 'In a chest.',
            uses: ['Swing'],
        });
        expect(lines(detail)).toEqual([['Where', 'In a chest.']]);
    });
});

describe("MISSIONS-22: a timeline entry's labelled Where, Needs and Reward lines, before its detail", () => {
    const ENTRY = {
        id: 'kafei',
        title: 'Meet at the inn',
        detail: 'Show the letter at the counter.',
        reward: [
            { count: 1, text: 'A mask' },
            { count: 2, text: 'A heart piece' },
        ],
        needsText: 'A room key.',
        where: 'The inn, after dark.',
    };

    it('labels each fact, in the one order, tiers one a line', () => {
        const row = timelineEntry(ENTRY);
        expect(lines(row)).toEqual([
            ['Where', 'The inn, after dark.'],
            ['Needs', 'A room key.'],
            ['Reward', '1 · A mask2 · A heart piece'],
        ]);
        expect(tiers(row)).toEqual(['1 · A mask', '2 · A heart piece']);
    });

    it('puts the detail after the lines, both under the title and status, not beside them', () => {
        const row = timelineEntry({ ...ENTRY, reward: 'A mask' });
        const block = row.querySelector(':scope > .goal-item-detail');
        expect([...(block?.children ?? [])].map(el => el.className)).toEqual([
            'facts',
            'sq-fairy-reward',
        ]);
        expect(block?.lastElementChild?.textContent).toBe(ENTRY.detail);
        expect(row.querySelector('.goal-item-main')?.textContent).toBe(
            'Meet at the innDay 1, 10:00',
        );
    });

    it('draws an entry from a plugin without the fields as before: its time and detail, no lines', () => {
        const row = timelineEntry({ id: 'old', title: 'Old', detail: 'A mask. Meet at the inn.' });
        expect(row.querySelector('.facts')).toBeNull();
        expect([...row.querySelectorAll('.goal-item-main > *')].map(el => el.textContent)).toEqual([
            'Old',
            'Day 1, 10:00',
            'A mask. Meet at the inn.',
        ]);
    });
});

describe("MISSIONS-23: a mission's labelled Where, Needs and Reward lines, before its detail", () => {
    const MISSION = {
        id: 'deliver',
        title: 'Deliver the letter',
        detail: 'Post it before midnight.',
        where: 'The post office.',
        needsText: 'The letter.',
        reward: [
            { count: 1, text: 'A wallet' },
            { count: 5, text: 'A heart piece' },
        ],
    };

    it('labels each fact, in the one order, tiers one a line', () => {
        const row = missionRow(MISSION);
        expect(lines(row)).toEqual([
            ['Where', 'The post office.'],
            ['Needs', 'The letter.'],
            ['Reward', '1 · A wallet5 · A heart piece'],
        ]);
        expect(tiers(row)).toEqual(['1 · A wallet', '5 · A heart piece']);
    });

    it('puts the detail after the lines, both under the title and status, not beside them', () => {
        const row = missionRow({ ...MISSION, reward: 'A wallet' });
        const block = row.querySelector(':scope > .goal-item-detail');
        expect([...(block?.children ?? [])].map(el => el.className)).toEqual([
            'facts',
            'sq-fairy-reward',
        ]);
        expect(block?.lastElementChild?.textContent).toBe(MISSION.detail);
        expect(row.querySelector('.goal-item-main')?.textContent).toBe('Deliver the letter');
    });

    it("draws an older pack's location as its Where line", () => {
        const row = missionRow({ id: 'old', title: 'Old', location: 'Windfall', detail: 'D.' });
        expect(lines(row)).toEqual([['Where', 'Windfall']]);
        expect(row.querySelector('.facts ~ .sq-fairy-reward')?.textContent).toBe('D.');
    });

    it('draws a mission without facts as before: its detail alone, no lines', () => {
        const row = missionRow({ id: 'plain', title: 'Plain', detail: 'Just go.' });
        expect(row.querySelector('.facts')).toBeNull();
        expect(row.querySelector(':scope > p.goal-item-detail')?.textContent).toBe('Just go.');
    });
});

describe('design rule 7: a checklist row, an item, a Ref entry, a timeline entry and a mission draw their facts alike', () => {
    it('gives the same lines for the same facts on all five', () => {
        const facts = {
            where: 'Out at night.',
            reward: [{ count: 10, text: 'A bigger wallet' }],
        };
        const row: CollectibleEntry = { id: 'r', name: 'Row', ...facts };
        const sheet = render(
            <ChecklistSheet
                set={{ id: 's', title: 'S', noun: 's' }}
                entries={[row]}
                state={state({ flags: {} })}
                locationName={() => 'Here'}
                currentLocationName={undefined}
                findWayfind={() => null}
                hideFound={false}
                onAsk={noop}
                onClose={noop}
                iconUrl={() => null}
                needItems={() => null}
                onShowCells={() => undefined}
                guide={stubGuide()}
            />,
        );
        sheet.click(sheet.button('All'));
        sheet.click(sheet.button(/^Row/));
        const html = (el: Element | null) => el?.querySelector('.facts')?.outerHTML;
        const drawn = html(sheet.container);
        expect(drawn).toBeDefined();
        expect(html(openItem({ id: 'i', title: 'I', ...facts }))).toBe(drawn);
        expect(html(openRef({ id: 'e', title: 'E', summary: 'S.', ...facts }))).toBe(drawn);
        expect(html(timelineEntry({ id: 't', title: 'T', ...facts }))).toBe(drawn);
        expect(html(missionRow({ id: 'm', title: 'M', ...facts }))).toBe(drawn);
    });
});
