import { describe, expect, it, vi } from 'vitest';
import type { OsDesktop } from '@mabelguide/sources';
import { CONNECT_NO_MAIN, runConnect } from './connect.js';
import type { InstallOpenIo } from './install-open.js';

/* `mabel connect` against an answer of the test's own (FIRSTRUN-05): its exit code and what it
 * says and opens, which the running daemon's tests don't reach. */

const desktop: OsDesktop = {
    platformName: 'linux',
    pageOpener: () => 'xdg-open',
    directAttach: true,
    waitsForFileInUse: false,
    tray: false,
    uninstallsFromPage: false,
    installFolderOf: () => null,
    findInstall: () => ({ install: { kind: 'unsupported' }, uninstaller: null }),
    recordInstalledVersion: () => Promise.resolve('unsupported'),
    pathSeparator: '/',
    hasScreen: () => true,
    elevated: () => false,
};

function ran(answer: object | null, over: Partial<InstallOpenIo> = {}) {
    const lines: string[] = [];
    const open = vi.fn((_program: string, _url: string) => Promise.resolve(true));
    const io: InstallOpenIo = {
        fetch: () =>
            Promise.resolve(
                new Response(JSON.stringify(answer ?? { error: 'nope' }), {
                    status: answer === null ? 500 : 200,
                }),
            ),
        say: line => lines.push(line),
        open,
        env: { DISPLAY: ':0' },
        desktop,
        uid: 1000,
        settingsOwner: 1000,
        ...over,
    };
    return runConnect(4310, io).then(exit => ({ exit, lines, open }));
}

describe('mabel connect (FIRSTRUN-05)', () => {
    it('FIRSTRUN-05: a problem the PC gives is said, and the exit is 1, though the page still opens', async () => {
        const r = await ran({ network: 'left-off', problem: 'no certificate' });
        expect(r.exit).toBe(1);
        expect(r.lines).toContain('no certificate');
        expect(r.open).toHaveBeenCalledOnce();
    });

    it('FIRSTRUN-05: a refusal from the PC is said in its words, and the exit is 1', async () => {
        const r = await ran(null);
        expect(r.exit).toBe(1);
        expect(r.lines).toEqual(['nope']);
        expect(r.open).not.toHaveBeenCalled();
    });

    it('FIRSTRUN-05: nothing turned on is said in words, and is not a failure', async () => {
        const r = await ran({ network: 'left-off', problem: null });
        expect(r.exit).toBe(0);
        expect(r.lines[0]).toBe(CONNECT_NO_MAIN);
    });

    it('FIRSTRUN-05: as root, or another account, the page is not opened: the link is printed', async () => {
        const root = await ran({ network: 'on', problem: null }, { uid: 0 });
        expect(root.open).not.toHaveBeenCalled();
        expect(root.lines.at(-1)).toBe(
            'Connect a phone or tablet: open http://localhost:4310/ on this computer.',
        );
        const other = await ran({ network: 'on', problem: null }, { settingsOwner: 1001 });
        expect(other.open).not.toHaveBeenCalled();
        const fine = await ran({ network: 'on', problem: null });
        expect(fine.open).toHaveBeenCalledOnce();
    });
});
