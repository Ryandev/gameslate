import { act, useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ManagingView, PairingApi } from '../hooks/usePairing.js';
import { pairingApi } from '../testing/pairing.js';
import { render } from '../testing/render.js';
import { DeviceList } from './DeviceList.js';
import { useSettingsInput } from './useSettingsInput.js';

/* The name field by the keys a pad's buttons come as (SETTINGS-845). */

const VIEW: ManagingView = {
    asker: 'pc',
    devices: [{ id: 'p1', name: 'iPhone · Safari', lastSeen: 0, connected: true, main: false }],
    pending: [],
    main: 'pc',
};

function Page(props: { api: PairingApi; go: () => void }) {
    const page = useRef<HTMLDivElement>(null);
    useSettingsInput(page, { place: 'share', later: [], go: props.go });
    return (
        <div ref={page}>
            <DeviceList view={VIEW} api={props.api} />
        </div>
    );
}
const escape = () =>
    act(() => {
        document.activeElement?.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
        );
    });

afterEach(() => document.body.replaceChildren());

describe('Escape and B in the name field', () => {
    it.each(['the field', 'Save'])(
        'SETTINGS-845: from %s Escape puts the field away, saves nothing and stays on the page; the next one goes back',
        from => {
            const api = pairingApi({ view: VIEW });
            const go = vi.fn();
            const r = render(<Page api={api} go={go} />);
            document.body.append(r.container);
            r.click(r.container.querySelector<HTMLButtonElement>('button.device-row') ?? undefined);
            r.click(r.button('Rename'));
            if (from === 'Save') act(() => r.button('Save')?.focus());
            escape();
            expect(r.container.querySelector('.device-rename')).toBeNull();
            expect(document.activeElement?.textContent).toBe('Rename');
            expect(go).not.toHaveBeenCalled();
            expect(api.rename).not.toHaveBeenCalled();
            escape();
            expect(go).toHaveBeenCalledTimes(1);
        },
    );

    it('SETTINGS-845: Escape in a field emptied by the player puts it away too, and never leaves the page', () => {
        const go = vi.fn();
        const r = render(<Page api={pairingApi({ view: VIEW })} go={go} />);
        document.body.append(r.container);
        r.click(r.container.querySelector<HTMLButtonElement>('button.device-row') ?? undefined);
        r.click(r.button('Rename'));
        /* no name typed yet, so the field starts empty */
        expect(r.container.querySelector('input')?.value).toBe('');
        expect(document.activeElement).toBe(r.container.querySelector('input'));
        escape();
        expect(r.container.querySelector('.device-rename')).toBeNull();
        expect(go).not.toHaveBeenCalled();
    });
});
