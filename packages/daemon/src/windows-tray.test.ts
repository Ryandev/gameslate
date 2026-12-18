import { describe, expect, it, vi } from 'vitest';
import { openPage } from './windows-tray.js';

describe('openPage', () => {
    it("TRAY-14: a browser opener that won't start is said and handed back, so the second double-click's window stops", async () => {
        const lines: string[] = [];
        const started = vi.fn();
        openPage(
            { program: '/nonexistent/gameslate-opener', url: 'http://192.168.1.20:4310/' },
            l => lines.push(l),
            started,
        );
        await vi.waitFor(() => expect(started).toHaveBeenCalledExactlyOnceWith(false));
        expect(lines).toEqual([
            "  Opening http://192.168.1.20:4310/ in this computer's browser",
            expect.stringMatching(/^\[open\] .*ENOENT/),
        ]);
    });

    it('TRAY-14: a browser opener that starts is handed back as started', async () => {
        const started = vi.fn();
        openPage({ program: process.execPath, url: '--version' }, () => {}, started);
        await vi.waitFor(() => expect(started).toHaveBeenCalledExactlyOnceWith(true));
    });
});
