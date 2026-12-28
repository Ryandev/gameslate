import { describe, expect, it } from 'vitest';
import { render } from '../testing/render.js';
import { SettingsBreadcrumbs } from './SettingsBreadcrumbs.js';

describe('SETTINGS-444: the breadcrumbs', () => {
    it('SETTINGS-444: the step shown is a label that can be cut short, on one line', () => {
        const r = render(
            <SettingsBreadcrumbs
                steps={[
                    { label: 'Settings', href: '#settings', onGo: () => undefined },
                    { label: 'A very long name', href: '#settings/x', onGo: () => undefined },
                ]}
            />,
        );
        const last = r.container.querySelector('li[aria-current="page"]');
        expect(last?.textContent).toBe('A very long name');
        expect(last?.querySelector('.settings-crumb-label')?.textContent).toBe('A very long name');
    });
});
