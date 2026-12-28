import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { pairingApi } from '../testing/pairing.js';
import { render } from '../testing/render.js';
import { DangerZone } from './DangerZone.js';

/* Settings → Danger zone → Factory reset (docs/specs/settings.md, SETTINGS-422, SETTINGS-432) */

const settle = () =>
    act(async () => {
        for (let i = 0; i < 5; i++) await Promise.resolve();
    });

describe('DangerZone', () => {
    it('SETTINGS-432: a Factory reset the PC refused leaves the popup open with the reason, and the player can try again or cancel', async () => {
        const reset = vi
            .fn<() => Promise<string | null>>()
            .mockResolvedValueOnce('the PC could not save')
            .mockResolvedValueOnce(null);
        const s = render(<DangerZone pairing={pairingApi({ reset })} />);
        s.click(s.button('Factory reset'));
        const confirm = () =>
            [...s.container.querySelectorAll('[role="dialog"] button')].find(
                b => b.textContent === 'Factory reset',
            );
        s.click(confirm() as HTMLElement);
        await settle();
        expect(reset).toHaveBeenCalledOnce();
        const dialog = s.container.querySelector('[role="dialog"]');
        expect(dialog).not.toBeNull();
        expect(dialog?.textContent).toContain('the PC could not save');
        expect(s.container.querySelector('[role="alert"]')).not.toBeNull();
        /* trying again, and it worked: the popup goes and the reason with it */
        s.click(confirm() as HTMLElement);
        await settle();
        expect(reset).toHaveBeenCalledTimes(2);
        expect(s.container.querySelector('[role="dialog"]')).toBeNull();
    });

    it('SETTINGS-432: a refused reset can be cancelled, and the reason is gone when it is opened again', async () => {
        const reset = vi.fn<() => Promise<string | null>>().mockResolvedValue('HTTP 500');
        const s = render(<DangerZone pairing={pairingApi({ reset })} />);
        s.click(s.button('Factory reset'));
        s.click(
            [...s.container.querySelectorAll('[role="dialog"] button')].find(
                b => b.textContent === 'Factory reset',
            ) as HTMLElement,
        );
        await settle();
        expect(s.container.textContent).toContain('HTTP 500');
        s.click(s.button('Cancel'));
        expect(s.container.querySelector('[role="dialog"]')).toBeNull();
        s.click(s.button('Factory reset'));
        expect(s.container.textContent).not.toContain('HTTP 500');
    });
});
