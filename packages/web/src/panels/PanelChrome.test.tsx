import { describe, expect, it } from 'vitest';
import { render } from '../testing/render.js';
import { PanelHeader } from './PanelChrome.js';

const header = (optionsInPage: boolean, isSinglePanel: boolean) =>
    render(
        <PanelHeader
            isSinglePanel={isSinglePanel}
            optionsInPage={optionsInPage}
            openPanelOptions={null}
            setOpenPanelOptions={() => undefined}
            onOpenGlobalSettings={() => undefined}
            icon={null}
            title="Items"
            optionsFor={{ id: 'inventory', label: 'Inventory' }}
        />,
    );

describe('PanelHeader', () => {
    it("with a theme's plates, puts only the options button in the page", () => {
        const r = header(true, false);
        expect(
            r.container.querySelector('.p-page-tools [aria-label="Inventory panel options"]'),
        ).not.toBeNull();
        expect(r.container.querySelector('[aria-label="Global settings"]')).toBeNull();
    });

    it('beside tabs shows nothing: the bar has the options button', () => {
        expect(header(false, false).container.innerHTML).toBe('');
    });
});
