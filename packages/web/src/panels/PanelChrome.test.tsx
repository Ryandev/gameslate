import { describe, expect, it } from 'vitest';
import { render } from '../testing/render.js';
import { PanelHeader } from './PanelChrome.js';

describe('PanelHeader', () => {
    it("SHELL-08: puts the panel's options button at the top of its page, and no cog", () => {
        const r = render(
            <PanelHeader
                openPanelOptions={null}
                setOpenPanelOptions={() => undefined}
                optionsFor={{ id: 'inventory', label: 'Inventory' }}
            />,
        );
        expect(
            r.container.querySelector('.p-page-tools [aria-label="Inventory panel options"]'),
        ).not.toBeNull();
        expect(r.container.querySelector('[aria-label="Global settings"]')).toBeNull();
    });
});
