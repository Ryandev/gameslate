import type { PluginView } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { render } from '../testing/render.js';
import { CreditLink, hasCredits, PluginCreditList } from './PluginCredits.js';

const plugin = (over: Partial<PluginView> = {}): PluginView => ({
    id: 'n64',
    name: 'Nintendo 64',
    version: '1.0.0',
    untested: false,
    updateNotices: [],
    installed: null,
    notices: false,
    author: null,
    credits: [],
    features: { live: { available: true, on: true }, assets: { available: false, on: false } },
    mayRead: [],
    files: { lines: [], grants: [], accepted: true, problem: null },
    games: [],
    ...over,
});

describe('a credit link', () => {
    it('SETTINGS-53: opens the site in a new tab with no referrer, its real host beside it, left to right', () => {
        const r = render(
            <CreditLink
                credit={{ name: 'zeldaret/oot', for: 'x', url: 'https://github.com/zeldaret/oot' }}
            />,
        );
        const a = r.container.querySelector('a');
        expect(a?.getAttribute('href')).toBe('https://github.com/zeldaret/oot');
        expect(a?.getAttribute('target')).toBe('_blank');
        expect(a?.getAttribute('rel')).toBe('noreferrer noopener');
        const host = r.container.querySelector('bdi.credit-host');
        expect(host?.getAttribute('dir')).toBe('ltr');
        expect(host?.textContent).toBe('github.com');
    });

    it('SETTINGS-53: shows a punycode host as it is written, never decoded', () => {
        const r = render(
            <CreditLink credit={{ name: 'apple', for: 'x', url: 'https://xn--80ak6aa92e.com/' }} />,
        );
        expect(r.container.querySelector('.credit-host')?.textContent).toBe('xn--80ak6aa92e.com');
    });

    it.each([
        'https://192.168.1.1/',
        'https://nas.lan/',
        'https://example.com/?tracking=1',
        'javascript:alert(1)',
        'http://example.com/',
    ])(
        'SETTINGS-53: renders the name as plain text, no link, for a URL the rule refuses: %s',
        url => {
            const r = render(<CreditLink credit={{ name: 'Name', for: 'x', url }} />);
            expect(r.container.querySelector('a, [href]')).toBeNull();
            expect(r.container.querySelector('.credit-host')).toBeNull();
            expect(r.text()).toBe('Name');
        },
    );

    it('SETTINGS-30, SETTINGS-53: shows markup in a name as text', () => {
        const r = render(
            <CreditLink credit={{ name: '<img src=x onerror=alert(1)>', for: 'x' }} />,
        );
        expect(r.container.querySelector('img')).toBeNull();
        expect(r.text()).toBe('<img src=x onerror=alert(1)>');
    });
});

/* what the plugin's Credits page shows (SETTINGS-315); the card's dropdown is gone, with its
 * scroll-into-view on open: a page has nothing to open */
describe("a plugin's credit list", () => {
    it('SETTINGS-53: holds the author, each credit with what it is for, and the notices link', () => {
        const r = render(
            <PluginCreditList
                plugin={plugin({
                    author: 'Someone',
                    notices: true,
                    credits: [
                        {
                            name: 'zeldaret/oot',
                            for: 'symbol addresses',
                            url: 'https://github.com/zeldaret/oot',
                        },
                    ],
                })}
            />,
        );
        expect(r.container.querySelector('.credit-author')?.textContent).toBe('By Someone');
        expect(r.container.querySelector('.credit-for')?.textContent).toBe('symbol addresses');
        const notices = r.container.querySelector('a.credit-notices');
        expect(notices?.textContent).toBe('Third-party notices');
        expect(notices?.getAttribute('href')).toBe('/api/plugin-notices/n64');
    });

    it('SETTINGS-53: holds only the notices link for a plugin with notices and no credits', () => {
        const r = render(<PluginCreditList plugin={plugin({ notices: true })} />);
        expect([...r.container.querySelectorAll('a')].map(a => a.textContent)).toEqual([
            'Third-party notices',
        ]);
    });

    it('SETTINGS-53: holds only the author line for a plugin with an author and nothing else', () => {
        const r = render(<PluginCreditList plugin={plugin({ author: 'Someone' })} />);
        const list = r.container.querySelector('.plugin-credits-list');
        expect(list?.textContent).toBe('By Someone');
        expect(list?.querySelectorAll('a, li')).toHaveLength(0);
    });

    it('SETTINGS-53: a plugin with nothing to credit has nothing to open', () => {
        expect(hasCredits(plugin())).toBe(false);
        expect(hasCredits(plugin({ author: 'Someone' }))).toBe(true);
        expect(hasCredits(plugin({ notices: true }))).toBe(true);
    });
});
