import { describe, expect, it, vi } from 'vitest';
import { render } from '../testing/render.js';
import { PairingRefusedBanner } from './PairingRefusedBanner.js';

const REASON = "That code didn't work. Check the eight digits, or get a new code on the PC.";

describe('PairingRefusedBanner', () => {
    it('PAIRING-42: says why the code paired nothing, with a × that dismisses it', () => {
        const onDismiss = vi.fn();
        const r = render(<PairingRefusedBanner reason={REASON} onDismiss={onDismiss} />);
        expect(r.container.querySelector('[role="alert"] p')?.textContent).toBe(REASON);
        const close = r.container.querySelector<HTMLButtonElement>('[aria-label="Dismiss"]');
        r.click(close ?? undefined);
        expect(onDismiss).toHaveBeenCalledTimes(1);
    });

    it('shows nothing with no refusal', () => {
        expect(render(<PairingRefusedBanner reason={null} onDismiss={() => {}} />).text()).toBe('');
    });
});
