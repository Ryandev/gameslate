import { expect, it, vi } from 'vitest';
import { DEFAULT_TIMEOUT_MS, withRoom } from '../tools/demo-room.mjs';

it('every context the demo makes gets room for a loaded laptop, and its own options', async () => {
    const setDefaultTimeout = vi.fn();
    const ctx = { setDefaultTimeout };
    const newContext = vi.fn((_opts?: never) => Promise.resolve(ctx));
    const browser = withRoom({ newContext });
    const opts = { viewport: null } as never;
    expect(await browser.newContext(opts)).toBe(ctx);
    expect(newContext).toHaveBeenCalledWith(opts);
    expect(setDefaultTimeout).toHaveBeenCalledWith(DEFAULT_TIMEOUT_MS);
    expect(DEFAULT_TIMEOUT_MS).toBeGreaterThan(30_000);
});
