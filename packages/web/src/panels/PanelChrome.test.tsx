import { describe, expect, it, vi } from 'vitest';
import { render } from '../testing/render.js';
import type { PanelId } from '../settings/appConfig.js';
import { OptionToggle, OptionTogglesPopover, PageTitleStrip } from './PanelChrome.js';

describe('PageTitleStrip', () => {
    it("SHELL-08: names the page and puts its options button at the strip's end", () => {
        const r = render(
            <PageTitleStrip
                openPanelOptions={null}
                setOpenPanelOptions={() => undefined}
                title="Items"
                optionsFor={{ id: 'inventory', label: 'Inventory' }}
            />,
        );
        const strip = r.container.querySelector('.p-page-tools');
        expect(strip?.querySelector('.p-page-title')?.textContent).toBe('Items');
        expect(strip?.lastElementChild?.getAttribute('aria-label')).toBe('Inventory panel options');
    });

    it('SHELL-08: a page without options shows only its title', () => {
        const r = render(
            <PageTitleStrip
                openPanelOptions={null}
                setOpenPanelOptions={() => undefined}
                title="Quest"
                optionsFor={null}
            />,
        );
        expect(r.container.querySelector('.p-page-title')?.textContent).toBe('Quest');
        expect(r.container.querySelector('button')).toBeNull();
    });
});

describe("a page's options", () => {
    it.each([
        ["closed: the button opens this page's options", null, 'inventory'],
        ['open: the same button closes them', 'inventory', null],
        ["another page's open: this page's take over", 'chat', 'inventory'],
    ] as const)('%s', (_name, open, next) => {
        const set = vi.fn<(next: PanelId | null) => void>();
        const r = render(
            <PageTitleStrip
                openPanelOptions={open}
                setOpenPanelOptions={set}
                title="Items"
                optionsFor={{ id: 'inventory', label: 'Inventory' }}
            />,
        );
        r.click(r.container.querySelector('button') ?? undefined);
        expect(set).toHaveBeenCalledWith(next);
    });

    it('a switch flips its own option and keeps the others; the cross closes', () => {
        const onChange = vi.fn<(next: { a?: boolean; b?: boolean }) => void>();
        const onClose = vi.fn<() => void>();
        const r = render(
            <OptionTogglesPopover
                title="Missions options"
                rows={[
                    ['a', 'Hide finished chapters'],
                    ['b', 'Hide completed side quests'],
                ]}
                options={{ a: false, b: true }}
                onChange={onChange}
                onClose={onClose}
            />,
        );
        r.click(r.button('Hide finished chapters'));
        expect(onChange).toHaveBeenLastCalledWith({ a: true, b: true });
        r.click(r.button('Hide completed side quests'));
        expect(onChange).toHaveBeenLastCalledWith({ a: false, b: false });
        expect(r.container.querySelectorAll('.switch.on')).toHaveLength(1);
        r.click(r.container.querySelector<HTMLButtonElement>('[aria-label="Close"]') ?? undefined);
        expect(onClose).toHaveBeenCalledOnce();
    });
});

describe('OptionToggle', () => {
    it('SETTINGS-500: draws a switch, not a tick, hidden from a screen reader, with the state on the button', () => {
        const r = render(
            <>
                <OptionToggle label="Keep awake" checked onToggle={() => undefined} asSwitch />
                <OptionToggle label="Other" checked={false} onToggle={() => undefined} />
            </>,
        );
        const [on, off] = [...r.container.querySelectorAll('button')];
        expect(on?.getAttribute('aria-checked')).toBe('true');
        expect(on?.querySelector('.switch.on')?.getAttribute('aria-hidden')).toBe('true');
        expect(on?.querySelector('svg')).toBeNull();
        expect(off?.querySelector('.switch')).not.toBeNull();
        expect(off?.querySelector('.switch.on')).toBeNull();
    });
});
