import { describe, expect, it } from 'vitest';
import type { PanelId } from './appConfig.js';
import { hiddenTabsFromSaved, tabRows, tabsShown, toggledHidden } from './tabs-shown.js';

const ALL: PanelId[] = ['map', 'inventory', 'missions', 'reference', 'chat'];

describe('tabsShown', () => {
    const rows: {
        name: string;
        offered: PanelId[];
        hidden: PanelId[];
        ai: boolean;
        shown: PanelId[];
    }[] = [
        {
            name: 'SETTINGS-866: an AI set up and nothing hidden changes nothing',
            offered: ALL,
            hidden: [],
            ai: true,
            shown: ALL,
        },
        {
            name: 'SETTINGS-866: Chat waits for an AI',
            offered: ALL,
            hidden: [],
            ai: false,
            shown: ['map', 'inventory', 'missions', 'reference'],
        },
        {
            name: 'SETTINGS-863: a hidden tab is out',
            offered: ALL,
            hidden: ['inventory'],
            ai: true,
            shown: ['map', 'missions', 'reference', 'chat'],
        },
        {
            name: 'SETTINGS-866: Chat the player hid stays out once an AI is set up',
            offered: ALL,
            hidden: ['chat'],
            ai: true,
            shown: ['map', 'inventory', 'missions', 'reference'],
        },
        {
            name: 'SETTINGS-862: a tab the game does not offer stays out',
            offered: ['inventory', 'chat'],
            hidden: [],
            ai: true,
            shown: ['inventory', 'chat'],
        },
        {
            name: 'SETTINGS-862: a hidden tab the game does not offer changes nothing',
            offered: ['map', 'chat'],
            hidden: ['reference'],
            ai: true,
            shown: ['map', 'chat'],
        },
        {
            name: 'SETTINGS-864: all offered tabs hidden shows the first offered',
            offered: ['inventory', 'missions'],
            hidden: ['inventory', 'missions', 'map'],
            ai: true,
            shown: ['inventory'],
        },
        {
            name: 'SETTINGS-864: only Chat offered and no AI still shows one tab',
            offered: ['chat'],
            hidden: [],
            ai: false,
            shown: ['chat'],
        },
    ];
    for (const r of rows) {
        it(`${r.name}`, () => {
            expect(tabsShown(r.offered, { hidden: r.hidden, aiSetUp: r.ai })).toEqual(r.shown);
        });
    }
});

describe('tabRows', () => {
    it('SETTINGS-862: one row for each offered tab, shown or hidden', () => {
        const out = tabRows(ALL, { hidden: ['missions'], aiSetUp: true });
        expect(out.map(r => [r.id, r.shown])).toEqual([
            ['map', true],
            ['inventory', true],
            ['missions', false],
            ['reference', true],
            ['chat', true],
        ]);
    });

    it('SETTINGS-864: the last tab shown cannot be switched off; the others can', () => {
        const out = tabRows(ALL, {
            hidden: ['inventory', 'missions', 'reference', 'chat'],
            aiSetUp: true,
        });
        expect(out.find(r => r.id === 'map')?.last).toBe(true);
        expect(out.filter(r => r.last)).toHaveLength(1);
        const two = tabRows(ALL, { hidden: ['inventory', 'missions', 'reference'], aiSetUp: true });
        expect(two.filter(r => r.last)).toHaveLength(0);
    });

    it('SETTINGS-867: with no AI Chat is waiting for one, and no other row is', () => {
        const out = tabRows(ALL, { hidden: [], aiSetUp: false });
        expect(out.filter(r => r.waitingForAi).map(r => r.id)).toEqual(['chat']);
        expect(out.find(r => r.id === 'chat')?.shown).toBe(false);
    });

    it('SETTINGS-867: once an AI is set up Chat is a row like the others', () => {
        const out = tabRows(ALL, { hidden: [], aiSetUp: true });
        expect(out.find(r => r.id === 'chat')).toMatchObject({ shown: true, waitingForAi: false });
    });

    it('SETTINGS-867: the only tab shown while Chat waits for an AI is the last', () => {
        const out = tabRows(['map', 'chat'], { hidden: [], aiSetUp: false });
        expect(out.find(r => r.id === 'map')?.last).toBe(true);
    });
});

describe('toggledHidden', () => {
    it('SETTINGS-863: hides a shown tab and shows a hidden one', () => {
        expect(toggledHidden([], 'map')).toEqual(['map']);
        expect(toggledHidden(['map', 'chat'], 'map')).toEqual(['chat']);
    });
});

describe('hiddenTabsFromSaved', () => {
    const cases: [string, unknown, PanelId[]][] = [
        ['nothing saved', undefined, []],
        ['not a list', 'map', []],
        ['an object', { map: true }, []],
        ['a list of tabs', ['map', 'chat'], ['map', 'chat']],
        ['unknown ids are dropped, the rest kept', ['map', 'tv', 3], ['map']],
        ['a repeat counts once', ['map', 'map'], ['map']],
    ];
    for (const [name, raw, want] of cases) {
        it(`SETTINGS-863: ${name}`, () => {
            expect(hiddenTabsFromSaved(raw)).toEqual(want);
        });
    }
});
