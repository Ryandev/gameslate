import { describe, expect, it } from 'vitest';
import type { PanelId } from '../appConfig.js';
import { render } from '../testing/render.js';
import { PanelToggles } from './GlobalSettingsModal.js';

const noMap = (p: PanelId) => p !== 'map';
const ALL_ON = { map: true, inventory: true, missions: true, reference: true, chat: true };

describe('settings for a game without a map', () => {
    it('leaves the map out of the panel toggles', () => {
        const page = render(
            <PanelToggles
                panels={ALL_ON}
                panelAvailable={noMap}
                onChangePanels={() => undefined}
            />,
        );
        expect(page.button(/^Map/)).toBeUndefined();
        expect(page.button(/^Inventory/)).toBeDefined();
    });
});
