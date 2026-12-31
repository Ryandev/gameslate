import { describe, expect, it, vi } from 'vitest';
import type { PanelId } from '../settings/appConfig.js';
import { render } from '../testing/render.js';
import { TabsPage } from './TabsPage.js';
import { TopBar } from './ShellChrome.js';
import { tabsShown, type TabRules } from '../settings/tabs-shown.js';
import type { Guide } from '../guides/guides.js';

const ALL: PanelId[] = ['map', 'inventory', 'missions', 'reference', 'chat'];

function page(rules: TabRules, offered: readonly PanelId[] = ALL) {
    const toggled: PanelId[] = [];
    const goAi = vi.fn();
    const r = render(
        <TabsPage
            offered={offered}
            rules={rules}
            onToggle={tab => toggled.push(tab)}
            onSetUpAi={goAi}
        />,
    );
    const row = (tab: PanelId) => r.container.querySelector(`[data-tab-row=${tab}]`);
    return { r, toggled, goAi, row };
}

describe('Settings → Tabs', () => {
    it('SETTINGS-862: one row for each tab the game offers, each with its state as a mark and a word', () => {
        const { row, r } = page({ hidden: ['missions'], aiSetUp: true }, [
            'map',
            'missions',
            'chat',
        ]);
        expect(
            [...r.container.querySelectorAll('[data-tab-row]')].map(e =>
                e.getAttribute('data-tab-row'),
            ),
        ).toEqual(['map', 'missions', 'chat']);
        expect(row('map')?.textContent).toContain('● Shown');
        expect(row('missions')?.textContent).toContain('○ Hidden');
        expect(row('inventory')).toBeNull();
        expect(row('missions')?.querySelector('[role=switch]')?.getAttribute('aria-checked')).toBe(
            'false',
        );
    });

    it('SETTINGS-863: pressing a switch asks for that tab to be switched', () => {
        const { row, r, toggled } = page({ hidden: [], aiSetUp: true });
        r.click(row('inventory')?.querySelector('button') ?? undefined);
        expect(toggled).toEqual(['inventory']);
    });

    it('SETTINGS-864: the last tab shown has its switch off-limits and says why; the others do not', () => {
        const last = page({
            hidden: ['inventory', 'missions', 'reference', 'chat'],
            aiSetUp: true,
        });
        expect(last.row('map')?.querySelector('button')?.disabled).toBe(true);
        expect(last.row('map')?.textContent).toContain('At least one tab stays on.');
        expect(last.row('inventory')?.querySelector('button')?.disabled).toBe(false);
        expect(last.r.text().match(/At least one tab stays on\./g)).toHaveLength(1);
        const two = page({ hidden: ['inventory', 'missions', 'reference'], aiSetUp: true });
        expect(two.r.text()).not.toContain('At least one tab stays on.');
    });

    it('SETTINGS-867: with no AI, Chat says it is hidden until one is set up, with a link and no switch', () => {
        const { row, goAi, r } = page({ hidden: [], aiSetUp: false });
        expect(row('chat')?.textContent).toContain('○ Hidden until you set up an AI.');
        expect(row('chat')?.querySelector('[role=switch]')).toBeNull();
        const link = [...(row('chat')?.querySelectorAll('a') ?? [])].find(
            a => a.textContent === 'Set up an AI',
        );
        expect(link?.getAttribute('href')).toBe('#settings/ai');
        r.click(link);
        expect(goAi).toHaveBeenCalledTimes(1);
        expect(row('map')?.querySelector('[role=switch]')).not.toBeNull();
    });

    it('SETTINGS-867: once an AI is set up Chat is a row with a switch like the others', () => {
        const { row } = page({ hidden: [], aiSetUp: true });
        expect(row('chat')?.querySelector('[role=switch]')?.getAttribute('aria-checked')).toBe(
            'true',
        );
        expect(row('chat')?.textContent).not.toContain('Hidden until');
    });
});

describe('the bar with tabs hidden', () => {
    const IGN: Guide = {
        id: 'g1',
        name: 'IGN',
        url: 'https://www.ign.com/g',
        frame: 'allowed',
        icon: true,
    };
    const bar = (rules: TabRules, guides: Guide[] = []) =>
        render(
            <TopBar
                enabledPanels={tabsShown(ALL, rules)}
                logo={null}
                tabIconSrc={() => null}
                titles={{}}
                guides={guides}
                onAddGuide={() => undefined}
                current="map"
                tabsDisabled={false}
                onSelect={() => undefined}
                onOpenSettings={() => undefined}
                needsCount={0}
            />,
        ).container;
    const tabs = (b: HTMLElement) =>
        [...b.querySelectorAll('[data-panel-tab]')].map(e => e.getAttribute('data-panel-tab'));

    it('SETTINGS-863: the bar shows only the tabs that are shown', () => {
        const b = bar({ hidden: ['inventory', 'reference'], aiSetUp: true });
        expect(tabs(b)).toEqual(['map', 'missions', 'chat', 'settings']);
    });

    it('SETTINGS-864: with every tab hidden but one, the cog is still there to reach Settings', () => {
        const b = bar({ hidden: ['inventory', 'missions', 'reference', 'chat'], aiSetUp: true });
        expect(tabs(b)).toEqual(['map', 'settings']);
    });

    it('SETTINGS-866: with no AI the bar has no Chat tab', () => {
        expect(tabs(bar({ hidden: [], aiSetUp: false }))).not.toContain('chat');
    });

    it('SETTINGS-869: a guide the player added stays whatever tabs are hidden', () => {
        const b = bar(
            { hidden: ['map', 'inventory', 'missions', 'reference', 'chat'], aiSetUp: false },
            [IGN],
        );
        expect(b.querySelectorAll('.fm-guide-tab')).toHaveLength(1);
    });
});
