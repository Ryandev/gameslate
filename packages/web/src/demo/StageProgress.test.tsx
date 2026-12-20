import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { downloads } from './downloads.js';
import { DownloadRow } from './StageProgress.js';

afterEach(() => downloads.reset());

function row(path: string) {
    const host = document.createElement('ul');
    const root = createRoot(host);
    act(() => root.render(<DownloadRow path={path} sizes={{ [path]: 10 }} />));
    const li = () => host.querySelector('li.demo-download');
    return { li, unmount: () => act(() => root.unmount()) };
}

describe("a download's row on the stage (DEMO-34)", () => {
    it('DEMO-34: waiting, then its bytes of its size, then "downloaded"; one refused says "failed"', async () => {
        const ok = row('game/a.wad');
        expect(ok.li()?.textContent).toContain('0.0 of 0.0 MB');
        await act(async () => {
            await downloads.track('game/a.wad', 10, new Response(new Uint8Array(10)));
        });
        expect(ok.li()?.textContent).toContain('downloaded');
        expect(ok.li()?.getAttribute('data-done')).toBe('true');
        ok.unmount();
        const bad = row('game/b.wad');
        await act(async () => {
            await downloads
                .fetch(() => Promise.resolve(new Response('', { status: 404 })), 'game/b.wad', 10)
                .catch(() => undefined);
        });
        expect(bad.li()?.textContent).toContain('failed');
        expect(bad.li()?.getAttribute('data-failed')).toBe('true');
        bad.unmount();
    });
});
