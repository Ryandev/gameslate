import { ReferenceEntrySchema, guardNotNull, type PadId } from '@mabelguide/sdk';
import { act } from 'react';
import { render } from '../testing/render.js';
import { PadPanel } from './PadPanel.js';

/* A use's cell as a player reads it, for the tests of what the box's left column draws and says. */

export const row = (label: string, buttons: string[], extra: object = {}) => ({
    label,
    detail: `${label} in full`,
    short: label,
    buttons,
    ...extra,
});

export function cellOf(pad: PadId, button: string, rows: object[], label: string) {
    const entry = ReferenceEntrySchema.parse({ id: 'e', title: 'E', pad, rows });
    const r = render(
        <PadPanel
            pad={pad}
            entries={[entry]}
            view={() => 'shown'}
            needName={() => null}
            width={820}
        />,
    );
    act(() => {
        /* the tap's own return value says nothing here */
        void r.container
            .querySelector(`[data-label="${button}"]`)
            ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const use = [...r.container.querySelectorAll<HTMLElement>('.pad-use')].find(u =>
        u.querySelector('.pad-use-text')?.textContent?.startsWith(label),
    );
    guardNotNull(use, `no use named ${label}`);
    return use ?? document.body;
}
export function when(u: HTMLElement): HTMLElement {
    const cell = u.querySelector<HTMLElement>('.pad-use-when');
    guardNotNull(cell, 'a use with no left column');
    return cell ?? document.body;
}
export const caption = (u: HTMLElement) => u.querySelector('.pad-use-cap')?.textContent ?? null;
