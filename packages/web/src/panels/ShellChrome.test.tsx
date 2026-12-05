import { describe, expect, it } from 'vitest';
import type { PanelId } from '../appConfig.js';
import { render } from '../testing/render.js';
import { AllPanelsHidden } from './ShellChrome.js';

const NONE_ON = { map: false, inventory: false, missions: false, reference: false, chat: false };

describe('AllPanelsHidden', () => {
    const shown = (available: (p: PanelId) => boolean) =>
        render(
            <AllPanelsHidden
                panels={NONE_ON}
                panelAvailable={available}
                onChangePanels={() => undefined}
                onOpenSettings={() => undefined}
            />,
        );

    it('offers back only the panels the game has', () => {
        const page = shown(p => p !== 'map' && p !== 'reference');
        expect(page.button('Show Map')).toBeUndefined();
        expect(page.button('Show Reference')).toBeUndefined();
        expect(page.button('Show Inventory')).toBeDefined();
        expect(page.button('Show Chat')).toBeDefined();
    });

    it('offers the map and Reference when the game has them', () => {
        const page = shown(() => true);
        expect(page.button('Show Map')).toBeDefined();
        expect(page.button('Show Reference')).toBeDefined();
    });
});
