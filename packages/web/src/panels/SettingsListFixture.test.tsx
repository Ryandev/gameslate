import { describe, expect, it } from 'vitest';
import { listProps } from '../../../../tools/ui-check-settings-list-fixture.mjs';
import { render } from '../testing/render.js';
import { SettingsPage } from './SettingsPage.js';

/* tools/ui-check-settings-list.mjs mounts SettingsPage with these props in Chromium; a prop the page
 * reads that they lack crashed the mount (a plugin without `games`, once Needs you read it). */
describe('the Settings list check fixture', () => {
    it.each([false, true])(
        'SETTINGS-168: its props (quiet: %s) mount the page and its list',
        quiet => {
            const r = render(<SettingsPage {...listProps(quiet)} />);
            expect(r.container.querySelector('.settings-page')).not.toBeNull();
            expect(r.container.querySelector('.settings-row')).not.toBeNull();
        },
    );
});
