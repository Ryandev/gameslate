import type { MapLandmark, RowPin, SpoilerLevel, TimelineView } from '@mabelguide/sdk';
import { createEvaluationContext } from '@mabelguide/sdk';
import { describe, expect, it, vi } from 'vitest';
import { packData, pin, state } from '../testing/fixtures.js';
import { stubGuide } from '../testing/guide.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { ReferencePanel } from '../panels/ReferencePanel.js';
import { InventoryLayouts } from './InventoryLayouts.js';
import { MissionList, TabTimelines } from './MissionList.js';

const noop = () => undefined;
const PINS: RowPin[] = [
    { when: { flag: 'has_letter' }, pinId: 'guard', locationId: 'gate' },
    { when: { flag: 'has_egg' }, pinId: 'cook', locationId: 'inn' },
];

/* every pin is on this map; routeTo hears which was opened */
function mapGuide() {
    const routeTo = vi.fn<(lm: MapLandmark) => void>();
    return { routeTo, guide: stubGuide({ pinHere: id => pin(id), routeTo }) };
}
const opened = (routeTo: ReturnType<typeof mapGuide>['routeTo']) =>
    routeTo.mock.calls.map(([lm]) => lm.id);

function missionRow(
    flags: Record<string, boolean | undefined>,
    { pins = PINS, level = 'all' }: { pins?: RowPin[] | null; level?: SpoilerLevel } = {},
) {
    const { guide, routeTo } = mapGuide();
    const all = Object.entries({ traded: false, lost: false, seen: false, ...flags });
    /* undefined: the flag isn't read */
    const s = state({
        flags: Object.fromEntries(all.flatMap(([k, v]) => (v === undefined ? [] : [[k, v]]))),
    });
    const { catalogue } = packData({
        missions: [
            {
                id: 'trade',
                title: 'Trade',
                group: 'side',
                done: { flag: 'traded' },
                failed: { flag: 'lost' },
                revealWhen: { flag: 'seen' },
                steps: [{ id: 'hand', label: 'Hand it over', done: { flag: 'traded' } }],
                ...(pins ? { pins } : {}),
            },
        ],
    });
    const r = render(
        underSpoilers(
            <MissionList
                missions={catalogue.missions}
                group="side"
                state={s}
                ctx={createEvaluationContext(catalogue, s)}
                hideDone={false}
                onAsk={noop}
                guide={guide}
            />,
            scopeAt(level, { state: s, catalogue }),
        ),
    );
    return { ...r, routeTo };
}

describe('MISSIONS-55: Show on map on a mission', () => {
    it.each([
        ['guard', { has_letter: true, has_egg: true }],
        ['cook', { has_letter: false, has_egg: true }],
    ])('opens %s, the first whose condition holds', (id, flags) => {
        const r = missionRow(flags);
        r.click(r.button('Show on map'));
        expect(opened(r.routeTo)).toEqual([id]);
    });

    it.each<[string, Record<string, boolean | undefined>]>([
        ['none holds', { has_letter: false, has_egg: false }],
        ['none is read', {}],
        ['the mission is done', { has_egg: true, traded: true }],
        ['the mission failed', { has_egg: true, lost: true }],
        ["the mission's own state is not read", { has_egg: true, traded: undefined }],
    ])('is not there when %s', (_, flags) => {
        const r = missionRow(flags);
        expect(r.text()).toContain('Trade');
        expect(r.button('Show on map')).toBeUndefined();
    });

    it('is not there on a row the level draws as "?", nor for a mission without pins', () => {
        const masked = missionRow({ has_egg: true }, { level: 'left' });
        expect(masked.text()).not.toContain('Trade');
        expect(masked.container.querySelector('.goal-item')).not.toBeNull();
        expect(masked.button('Show on map')).toBeUndefined();
        const plain = missionRow({ has_egg: true }, { pins: null });
        expect(plain.container.querySelector('.goal-item')).not.toBeNull();
        expect(plain.container.querySelector('.goal-item-acts')).toBeNull();
    });
});

describe('MISSIONS-56: Show on map on a timeline entry', () => {
    const draw = (status: TimelineView['entries'][number]['status'], pins?: RowPin[]) => {
        const { guide, routeTo } = mapGuide();
        const timeline: TimelineView = {
            id: 't',
            title: 'Notebook',
            entries: [{ id: 'e', title: 'Anju', when: 'Now', status, ...(pins ? { pins } : {}) }],
        };
        const r = render(
            <TabTimelines
                timelines={[timeline]}
                tab="side"
                options={{
                    showPersonalNotes: false,
                    hideCompletedSideQuests: false,
                    hideFinishedChapters: false,
                }}
                onAsk={noop}
                guide={guide}
                gameState={state({ flags: { has_letter: false, has_egg: true } })}
                ctx={{}}
            />,
        );
        return { ...r, routeTo };
    };

    it.each(['now', 'soon', 'later', 'partial'] as const)('opens its pin while %s', status => {
        const r = draw(status, PINS);
        r.click(r.button('Show on map'));
        expect(opened(r.routeTo)).toEqual(['cook']);
    });

    it('is not there once done or missed, nor without pins', () => {
        expect(draw('done', PINS).button('Show on map')).toBeUndefined();
        expect(draw('missed', PINS).button('Show on map')).toBeUndefined();
        expect(draw('now').container.querySelector('.goal-item-acts')).toBeNull();
    });
});

describe("ITEMS-91: Show on map on an item's card", () => {
    const card = (flags: Record<string, boolean>, entry: object, inventory: string[] = []) => {
        const { guide, routeTo } = mapGuide();
        const r = render(
            underSpoilers(
                <InventoryLayouts
                    catalogue={
                        packData({
                            items: [{ id: 'hook', label: 'Hook' }],
                            inventoryLayouts: [
                                {
                                    kind: 'slotGrid',
                                    id: 'g',
                                    title: 'Gear',
                                    columns: 2,
                                    slots: ['hook'],
                                },
                            ],
                            itemGuide: [{ id: 'hook', title: 'Hook', item: 'hook', ...entry }],
                        }).catalogue
                    }
                    state={state({ inventory, flags })}
                    iconUrl={() => null}
                    onAsk={noop}
                    onOpenCounter={noop}
                    guide={guide}
                    checklistSets={new Set()}
                    hideFound={false}
                />,
                scopeAt('all'),
            ),
        );
        r.click(r.button(/Hook/));
        return { ...r, routeTo };
    };

    it.each([[[]], [['hook']]])('opens the first pin that holds, holding %j', inventory => {
        const r = card({ has_letter: false, has_egg: true }, { pins: PINS }, inventory);
        r.click(r.button('Show on map'));
        expect(opened(r.routeTo)).toEqual(['cook']);
    });

    it('is not there when none holds, and an entry with one pin opens it as before', () => {
        const none = card({ has_letter: false, has_egg: false }, { pins: PINS });
        expect(none.container.querySelector('.slot-detail-guide')).not.toBeNull();
        expect(none.button('Show on map')).toBeUndefined();
        const one = card({}, { pinId: 'smith', locationId: 'town' });
        one.click(one.button('Show on map'));
        expect(opened(one.routeTo)).toEqual(['smith']);
    });
});

describe('ITEMS-91: Show on map on a Ref entry, wherever Ref draws one', () => {
    const first = (r: ReturnType<typeof render>, selector: string) =>
        r.container.querySelector<HTMLElement>(selector) ?? undefined;
    const open = (section: object, manual: object, tap: (r: ReturnType<typeof render>) => void) => {
        const { guide, routeTo } = mapGuide();
        guide.iconSrc = id => `/icons/${id}.png`;
        const s = state({ flags: { has_letter: false, has_egg: true } });
        const entry = { id: 'hook', title: 'Hook', summary: 'It pulls.', icon: 'pic', pins: PINS };
        const r = render(
            underSpoilers(
                <ReferencePanel
                    titleStrip={null}
                    openPanelOptions={null}
                    setOpenPanelOptions={noop}
                    pack={packData({
                        reference: [
                            {
                                id: 'gear',
                                title: 'Gear',
                                entries: [entry],
                                defaultOpen: true,
                                ...section,
                            },
                        ],
                        ...manual,
                    })}
                    packLoading={false}
                    gameState={s}
                    refOpen={{}}
                    onToggleSection={noop}
                    guide={guide}
                    actorNotes={null}
                    actorPictureSrc={() => null}
                />,
                scopeAt('all', { state: s }),
            ),
        );
        tap(r);
        r.click(r.button('Show on map'));
        return opened(routeTo);
    };

    it.each<[string, object, object, (r: ReturnType<typeof render>) => void]>([
        ['a list row', {}, {}, r => r.click(r.button(/Hook/))],
        ['a slot', { slots: { columns: 2 } }, {}, r => r.click(first(r, '.mm-mask-slot'))],
        [
            "a manual page's tile",
            {},
            { manual: { sections: [{ id: 'g', title: 'Kit', kind: 'items', ref: 'gear' }] } },
            r => {
                r.click(r.button('Kit'));
                r.click(first(r, '.ref-page .actor-tile-btn'));
            },
        ],
    ])('%s opens the first pin that holds', (_, section, manual, tap) => {
        expect(open(section, manual, tap)).toEqual(['cook']);
    });
});
