import { describe, expect, it } from 'vitest';
import { render } from '../testing/render.js';
import { GuidePage } from './GuidePage.js';
import { GuideInFront } from './GuideSlots.js';
import type { GuideTabs } from './useGuideTabs.js';
import { GUIDE_SANDBOX, guideHost, guideLetter, opensInFrame, type Guide } from './guides.js';

const guide = (over: Partial<Guide> = {}): Guide => ({
    id: 'g1',
    name: 'IGN',
    url: 'https://www.ign.com/guides/x',
    frame: 'allowed',
    icon: false,
    ...over,
});

describe('a guide’s page', () => {
    it('GUIDES-13: frames the guide sandboxed, never allowed to navigate GameSlate, with no referrer', () => {
        const { container } = render(
            <GuidePage guide={guide()} onRemove={() => Promise.resolve(true)} />,
        );
        const frame = container.querySelector('iframe');
        expect(frame?.getAttribute('src')).toBe('https://www.ign.com/guides/x');
        expect(frame?.getAttribute('sandbox')).toBe(GUIDE_SANDBOX);
        expect(frame?.getAttribute('sandbox')).not.toContain('allow-top-navigation');
        expect(frame?.getAttribute('referrerpolicy')).toBe('no-referrer');
    });

    it('GUIDES-11: has a thin bar with the site, Reload and Open in browser', () => {
        const { container } = render(
            <GuidePage guide={guide()} onRemove={() => Promise.resolve(true)} />,
        );
        expect(container.querySelector('.guide-host')?.textContent).toBe('www.ign.com');
        const open = container.querySelector<HTMLAnchorElement>('.guide-open');
        expect(open?.getAttribute('href')).toBe('https://www.ign.com/guides/x');
        expect(open?.getAttribute('target')).toBe('_blank');
        expect(open?.getAttribute('rel')).toContain('noopener');
        expect(container.textContent).toContain('Reload');
    });

    it('GUIDES-11: Reload loads the guide again from its saved address', () => {
        const r = render(<GuidePage guide={guide()} onRemove={() => Promise.resolve(true)} />);
        const before = r.container.querySelector('iframe');
        r.click(
            [...r.container.querySelectorAll<HTMLElement>('button')].find(b =>
                b.textContent?.includes('Reload'),
            ),
        );
        const after = r.container.querySelector('iframe');
        expect(after).not.toBe(before);
        expect(after?.getAttribute('src')).toBe('https://www.ign.com/guides/x');
    });

    it('GUIDES-14: a site that refuses is not framed: one note and a button that opens the browser', () => {
        const { container } = render(
            <GuidePage
                guide={guide({ frame: 'refused' })}
                onRemove={() => Promise.resolve(true)}
            />,
        );
        expect(container.querySelector('iframe')).toBeNull();
        expect(container.querySelector('.guide-refused')?.textContent).toContain(
            'doesn’t let other apps show it',
        );
        expect(container.querySelector('.guide-refused a')?.getAttribute('href')).toBe(
            'https://www.ign.com/guides/x',
        );
    });

    it('GUIDES-14: a site the check could not tell is tried in the frame, the browser one tap away', () => {
        const { container } = render(
            <GuidePage
                guide={guide({ frame: 'unknown' })}
                onRemove={() => Promise.resolve(true)}
            />,
        );
        expect(container.querySelector('iframe')).not.toBeNull();
        expect(container.querySelector('.guide-bar .guide-open')).not.toBeNull();
        expect(opensInFrame(guide({ frame: 'unknown' }))).toBe(true);
        expect(opensInFrame(guide({ frame: 'refused' }))).toBe(false);
    });

    it('GUIDES-11: Remove asks first, and only the second tap removes', () => {
        let removed = 0;
        const r = render(
            <GuidePage
                guide={guide()}
                onRemove={() => {
                    removed += 1;
                    return Promise.resolve(true);
                }}
            />,
        );
        r.click(r.container.querySelector<HTMLElement>('.guide-remove') ?? undefined);
        expect(removed).toBe(0);
        const confirm = r.container.querySelector<HTMLElement>('.guide-remove.danger-btn');
        expect(confirm?.textContent).toBe('Remove this guide');
        r.click(confirm ?? undefined);
        expect(removed).toBe(1);
    });

    it('GUIDES-11: an armed Remove does not carry over to the next guide in front', () => {
        const tabs = (open: Guide) =>
            ({
                open,
                needsReload: () => false,
                removeError: null,
                listError: null,
                remove: () => Promise.resolve(true),
            }) as unknown as GuideTabs;
        const r = render(<GuideInFront guides={tabs(guide({ id: 'a' }))} />);
        r.click(r.container.querySelector<HTMLElement>('.guide-remove') ?? undefined);
        expect(r.container.querySelector('.guide-remove.danger-btn')).not.toBeNull();
        r.rerender(<GuideInFront guides={tabs(guide({ id: 'b' }))} />);
        expect(r.container.querySelector('.guide-remove.danger-btn')).toBeNull();
    });

    it('GUIDES-11: Keep steps back out of removing', () => {
        let removed = 0;
        const r = render(
            <GuidePage
                guide={guide()}
                onRemove={() => {
                    removed += 1;
                    return Promise.resolve(true);
                }}
            />,
        );
        r.click(r.container.querySelector<HTMLElement>('.guide-remove') ?? undefined);
        r.click(
            [...r.container.querySelectorAll<HTMLElement>('button')].find(
                b => b.textContent === 'Keep',
            ),
        );
        expect(r.container.querySelector('.danger-btn')).toBeNull();
        expect(removed).toBe(0);
    });

    it('GUIDES-11: the bar names the site first, and a removal that failed is said on this page', () => {
        const { container } = render(
            <GuidePage
                guide={guide()}
                problem="no such guide"
                onRemove={() => Promise.resolve(false)}
            />,
        );
        expect(container.querySelector('.guide-bar')?.firstElementChild?.className).toBe(
            'guide-host',
        );
        expect(container.querySelector('.guide-problem')?.textContent).toBe('no such guide');
    });

    it('GUIDES-16: a guide the page was not served a policy for is not framed: reload, or the browser', () => {
        const { container } = render(
            <GuidePage guide={guide()} needsReload onRemove={() => Promise.resolve(true)} />,
        );
        expect(container.querySelector('iframe')).toBeNull();
        expect(container.querySelector('.guide-refused')?.textContent).toContain(
            'Reload GameSlate',
        );
        expect(container.querySelector('.guide-refused a')?.getAttribute('href')).toBe(guide().url);
    });
});

describe('guide names', () => {
    it('GUIDES-11: a letter tile takes the first letter of the name, in capitals, whole characters', () => {
        const url = 'https://www.ign.com/';
        expect(guideLetter('nintendo life', url)).toBe('N');
        expect(guideLetter('  ign', url)).toBe('I');
        expect(guideLetter('😀 fun', url)).toBe('😀');
        expect(guideLetter('  ', url)).toBe('I');
    });
    it('GUIDES-11: the bar names the site, not the path or its credentials', () => {
        expect(guideHost('https://www.ign.com/a/b?c=1')).toBe('www.ign.com');
    });
});
