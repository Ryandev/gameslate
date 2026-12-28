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

    it('SETTINGS-485: a label of ten letters is short, eleven is long; the last step is classed too', () => {
        const go = () => undefined;
        const r = render(
            <SettingsBreadcrumbs
                steps={[
                    { label: 'Settings', href: '#a', onGo: go },
                    { label: '0123456789', href: '#b', onGo: go },
                    { label: '01234567890', href: '#c', onGo: go },
                    { label: 'Credits', href: '#d', onGo: go },
                    { label: 'Some Plugin Name', href: '#e', onGo: go },
                ]}
            />,
        );
        const classes = [...r.container.querySelectorAll('li')].map(li =>
            li.classList.contains('long'),
        );
        /* Settings, ten letters, eleven letters, Credits (not last here), the plugin name (last) */
        expect(classes).toEqual([false, false, true, false, true]);
        expect(r.container.querySelector('li[aria-current="page"]')?.className).toBe('long');
    });

    it('SETTINGS-485: "Credits" as the last step is short', () => {
        const go = () => undefined;
        const r = render(
            <SettingsBreadcrumbs
                steps={[
                    { label: 'Settings', href: '#a', onGo: go },
                    { label: 'Credits', href: '#d', onGo: go },
                ]}
            />,
        );
        expect(r.container.querySelector('li[aria-current="page"]')?.className).toBe('');
    });
});
