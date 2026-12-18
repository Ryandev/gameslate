import { act } from 'react';
import { describe, expect, it } from 'vitest';
import { render } from '../testing/render.js';
import { AddGuideDialog } from './AddGuideDialog.js';

/* React tracks the value itself: set it through the prototype's setter, as a browser does */
const type = (el: HTMLInputElement, value: string) =>
    act(() => {
        /* the setter is called on the element, so it isn't unbound */
        // eslint-disable-next-line @typescript-eslint/unbound-method
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        setter?.call(el, value);
        el.dispatchEvent(new Event('input', { bubbles: true }));
    });
const submit = (form: HTMLFormElement) =>
    act(() => {
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

describe('the add-a-guide box', () => {
    it('GUIDES-11: names the game, takes an address and a name, and says it is kept on the PC', () => {
        const { container } = render(
            <AddGuideDialog
                gameTitle="TimeSplitters 2"
                error={null}
                onAdd={() => Promise.resolve(true)}
                onClose={() => 0}
            />,
        );
        expect(container.querySelector('h2')?.textContent).toBe('Add a guide for TimeSplitters 2');
        expect(container.textContent).toContain('kept on this PC');
        expect(container.querySelector('[aria-label="Guide address"]')).not.toBeNull();
    });

    it('GUIDES-11: Add stays off until there is an address, then sends the address and name and closes', async () => {
        const sent: string[][] = [];
        let closed = 0;
        const r = render(
            <AddGuideDialog
                gameTitle="G"
                error={null}
                onAdd={(u, n) => {
                    sent.push([u, n]);
                    return Promise.resolve(true);
                }}
                onClose={() => (closed += 1)}
            />,
        );
        const add = r.button('Add');
        expect(add?.disabled).toBe(true);
        type(
            r.container.querySelector('[aria-label="Guide address"]') as HTMLInputElement,
            'https://www.ign.com/g',
        );
        type(
            r.container.querySelector('[aria-label="Name (optional)"]') as HTMLInputElement,
            'IGN',
        );
        expect(r.button('Add')?.disabled).toBe(false);
        submit(r.container.querySelector('form') as HTMLFormElement);
        await act(() => Promise.resolve());
        expect(sent).toEqual([['https://www.ign.com/g', 'IGN']]);
        expect(closed).toBe(1);
    });

    it('GUIDES-11: when the PC refuses the address the box stays up with its reason', async () => {
        let closed = 0;
        const r = render(
            <AddGuideDialog
                gameTitle="G"
                error="A guide has to be https"
                onAdd={() => Promise.resolve(false)}
                onClose={() => (closed += 1)}
            />,
        );
        type(
            r.container.querySelector('[aria-label="Guide address"]') as HTMLInputElement,
            'http://x.com',
        );
        submit(r.container.querySelector('form') as HTMLFormElement);
        await act(() => Promise.resolve());
        expect(closed).toBe(0);
        expect(r.container.querySelector('[role="alert"]')?.textContent).toBe(
            'A guide has to be https',
        );
    });
});
