import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { render } from '../testing/render.js';
import { SettingsButton } from './SettingsButton.js';
import { SettingsPopup, type AskingPopupProps } from './SettingsPopup.js';

const attached: HTMLElement[] = [];
afterEach(() => {
    for (const el of attached.splice(0)) el.remove();
    document.documentElement.className = '';
});

function popup(over: Partial<AskingPopupProps> = {}) {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    const r = render(
        <SettingsPopup
            title="Delete the maps?"
            goes="The maps built for Doom, 120 MB."
            stays="Your saves, your notes and the game."
            confirm="Delete maps"
            kind="danger"
            onConfirm={onConfirm}
            onCancel={onCancel}
            {...over}
        />,
    );
    /* focus only works on an element in the document */
    document.body.append(r.container);
    attached.push(r.container);
    return { r, onConfirm, onCancel };
}

const press = (key: string) =>
    act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key }));
    });

describe('SettingsPopup', () => {
    it('SETTINGS-161: Tab stays inside over every focusable thing, not its buttons only', () => {
        const { r } = popup();
        const box = r.container.querySelector<HTMLElement>('.settings-popup');
        const field = document.createElement('input');
        box?.querySelector('dl')?.after(field);
        const last = r.button('Delete maps');
        last?.focus();
        const tab = (shiftKey: boolean) =>
            act(() => {
                document.activeElement?.dispatchEvent(
                    new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true }),
                );
            });
        tab(false);
        expect(document.activeElement).toBe(field);
        field.focus();
        tab(true);
        expect(document.activeElement).toBe(last);
    });

    it('SETTINGS-161: the focus goes back to what opened the popup when it closes', () => {
        const opener = document.createElement('button');
        document.body.append(opener);
        opener.focus();
        const { r } = popup();
        /* the popup is in the document now: the focus is in it, as autofocus puts it */
        r.button('Cancel')?.focus();
        expect(r.button('Cancel')).toBe(document.activeElement);
        r.unmount();
        expect(document.activeElement).toBe(opener);
        opener.remove();
    });

    it('SETTINGS-161: under StrictMode the focus stays on Cancel, and goes to the opener only when it closes', () => {
        const opener = document.createElement('button');
        const host = document.createElement('div');
        document.body.append(opener, host);
        attached.push(opener, host);
        opener.focus();
        const root = createRoot(host);
        const popup = (
            <StrictMode>
                <SettingsPopup
                    title="Delete the maps?"
                    goes="The maps."
                    stays="Your saves."
                    confirm="Delete maps"
                    kind="danger"
                    onConfirm={vi.fn()}
                    onCancel={vi.fn()}
                />
            </StrictMode>
        );
        act(() => root.render(popup));
        /* StrictMode mounted, unmounted and mounted it again: Cancel still has the focus */
        expect(document.activeElement?.textContent).toBe('Cancel');
        act(() => root.render(<p>closed</p>));
        expect(document.activeElement).toBe(opener);
        act(() => root.unmount());
    });

    it('SETTINGS-160: Escape cancels', () => {
        const { onCancel, onConfirm } = popup();
        press('Escape');
        expect(onCancel).toHaveBeenCalledOnce();
        expect(onConfirm).not.toHaveBeenCalled();
    });

    it('SETTINGS-160: a tap outside cancels, a tap inside does not', () => {
        const { r, onCancel } = popup();
        r.click(r.container.querySelector<HTMLElement>('.settings-popup') ?? undefined);
        r.click(r.container.querySelector('h2') ?? undefined);
        expect(onCancel).not.toHaveBeenCalled();
        r.click(r.container.querySelector<HTMLElement>('.settings-popup-backdrop') ?? undefined);
        expect(onCancel).toHaveBeenCalledOnce();
    });

    it('SETTINGS-160: a popup over a popup is a bug that fails loudly', () => {
        popup();
        vi.spyOn(console, 'error').mockImplementation(() => {});
        expect(() => popup()).toThrow(/popup was opened over a popup/);
    });

    it('SETTINGS-160: one popup can follow another once the first is gone', () => {
        const { r } = popup();
        r.unmount();
        expect(() => popup()).not.toThrow();
    });

    it('SETTINGS-161: Cancel has the focus first, not the button that does the thing', () => {
        /* the first thing focused as it opens (before the test can attach it to the document) */
        const focused = vi.spyOn(HTMLElement.prototype, 'focus');
        const { r } = popup();
        expect(focused.mock.contexts[0]).toBe(r.button('Cancel'));
        focused.mockRestore();
    });

    it('SETTINGS-161: Tab stays in the popup, from its last button to its first', () => {
        const { r } = popup();
        const last = r.button('Delete maps');
        last?.focus();
        const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
        act(() => {
            last?.dispatchEvent(tab);
        });
        expect(tab.defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(r.button('Cancel'));
    });

    it('SETTINGS-161: the page behind does not scroll while it is open, and does after', () => {
        const { r } = popup();
        expect(document.documentElement.classList.contains('settings-popup-open')).toBe(true);
        r.unmount();
        expect(document.documentElement.classList.contains('settings-popup-open')).toBe(false);
    });

    it('SETTINGS-162: says what goes and what stays before its buttons', () => {
        const { r } = popup();
        const words = r.text();
        expect(words.indexOf('The maps built for Doom, 120 MB.')).toBeGreaterThan(-1);
        expect(words.indexOf('Your saves, your notes and the game.')).toBeGreaterThan(
            words.indexOf('The maps built for Doom, 120 MB.'),
        );
        expect(words.indexOf('Your saves')).toBeLessThan(words.indexOf('Cancel'));
        const labels = [...r.container.querySelectorAll('dt')].map(t => t.textContent);
        expect(labels).toEqual(['Goes', 'Stays']);
    });

    it('SETTINGS-162: is the only confirmation: its button does the thing at once', () => {
        const { r, onConfirm } = popup();
        r.click(r.button('Delete maps'));
        expect(onConfirm).toHaveBeenCalledOnce();
        expect(r.container.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    });
});

describe('SettingsPopup: a notice and extra content', () => {
    function notice(extra?: ReactNode) {
        const onCancel = vi.fn();
        const r = render(
            <SettingsPopup
                kind="notice"
                title="Uninstall GameSlate"
                says="Do it on the PC itself."
                onCancel={onCancel}
                extra={extra}
            />,
        );
        document.body.append(r.container);
        attached.push(r.container);
        return { r, onCancel };
    }

    it('SETTINGS-430: a notice says one thing, has no Goes and Stays, no confirm, and Close has the focus', () => {
        const focused = vi.spyOn(HTMLElement.prototype, 'focus');
        const { r, onCancel } = notice();
        expect(focused.mock.contexts[0]).toBe(r.button('Close'));
        focused.mockRestore();
        expect(r.text()).toContain('Do it on the PC itself.');
        expect(r.container.querySelector('dl')).toBeNull();
        expect([...r.container.querySelectorAll('button')].map(b => b.textContent)).toEqual([
            'Close',
        ]);
        r.click(r.button('Close'));
        expect(onCancel).toHaveBeenCalledOnce();
        press('Escape');
        expect(onCancel).toHaveBeenCalledTimes(2);
    });

    it('SETTINGS-430: extra content sits between what it says and the buttons, inside Tab’s ring', () => {
        const { r } = popup({ extra: <input aria-label="Keep it" /> });
        const field = r.container.querySelector('input');
        const html = r.container.innerHTML;
        expect(html.indexOf('Your saves')).toBeLessThan(html.indexOf('<input'));
        expect(html.indexOf('<input')).toBeLessThan(html.indexOf('Cancel'));
        const last = r.button('Delete maps');
        last?.focus();
        const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
        act(() => {
            last?.dispatchEvent(tab);
        });
        /* the input is the first thing the ring holds */
        expect(document.activeElement).toBe(field);
    });
});

describe('SettingsButton', () => {
    it.each([
        ['next', 'settings-btn settings-btn-next'],
        ['plain', 'settings-btn settings-btn-plain'],
        ['danger', 'settings-btn settings-btn-danger'],
    ] as const)(
        'SETTINGS-163: a %s button wears %s, with its words and no tooltip',
        (kind, cls) => {
            const r = render(
                <SettingsButton kind={kind} onClick={() => undefined}>
                    Install
                </SettingsButton>,
            );
            const b = r.button('Install');
            expect(b?.className).toBe(cls);
            expect(b?.hasAttribute('title')).toBe(false);
            expect(b?.querySelector('svg, img')).toBeNull();
        },
    );

    it('SETTINGS-163, SETTINGS-585: the popup holds its two buttons together in one popup group, Cancel first', () => {
        const { r } = popup();
        const group = r.container.querySelector('.settings-btns');
        expect(group?.classList.contains('settings-btns-popup')).toBe(true);
        expect([...(group?.querySelectorAll('button') ?? [])].map(b => b.textContent)).toEqual([
            'Cancel',
            'Delete maps',
        ]);
        expect(r.button('Delete maps')?.className).toContain('settings-btn-danger');
    });
});
