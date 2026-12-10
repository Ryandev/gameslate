import { describe, expect, it } from 'vitest';
import { render } from '../testing/render.js';
import { PageTitleStrip } from './PanelChrome.js';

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
