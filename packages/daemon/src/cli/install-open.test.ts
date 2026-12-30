import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GameSlateDaemon } from '../server.js';
import type { OsDesktop } from '@gameslate/sources';
import {
    installOpening,
    noScreenSentence,
    runInstallOpen,
    type InstallFacts,
} from './install-open.js';

/* What the install does about opening GameSlate's page (PAIRING-47..49, 52..55, 58). */

const PORT = 4310;
const LINK = 'http://chimeraos.local:4310/';
const HERE = `http://localhost:${PORT}/`;
const DESKTOP: NodeJS.ProcessEnv = { DISPLAY: ':0' };

/* The OS's own answers are held by OSDESK-08 and 09 in packages/sources; here the desktop says
 * what it is told: a screen when DISPLAY is set and no SSH variable is, elevated when ELEVATED is. */
const linuxDesktop: OsDesktop = {
    platformName: 'linux',
    pageOpener: () => 'xdg-open',
    directAttach: true,
    waitsForFileInUse: false,
    tray: false,
    uninstallsFromPage: false,
    installFolderOf: () => null,
    findInstall: () => ({ install: { kind: 'unsupported' }, uninstaller: null }),
    pathSeparator: '/',
    hasScreen: env => env.DISPLAY !== undefined && env.SSH_CONNECTION === undefined,
    elevated: env => env.ELEVATED === '1',
};
const windowsDesktop = (elevated: boolean): OsDesktop => ({
    ...linuxDesktop,
    platformName: 'win32',
    pageOpener: env => `${env.SystemRoot}\\explorer.exe`,
    hasScreen: () => true,
    elevated: () => elevated,
});

function facts(over: Partial<InstallFacts> = {}): InstallFacts {
    return {
        port: PORT,
        env: DESKTOP,
        desktop: linuxDesktop,
        uid: 1000,
        settingsOwner: 1000,
        main: 'none',
        gameRunning: false,
        shareLink: null,
        ...over,
    };
}
const printed = (f: InstallFacts) => {
    const r = installOpening(f);
    expect(r.kind).toBe('print');
    return r.kind === 'print' ? r.lines.join('\n') : '';
};

describe('the install opens GameSlate’s own page', () => {
    it('PAIRING-47: on a PC with a screen, a session of the player’s and no primary device, it opens the page once and says so', () => {
        const r = installOpening(facts());
        expect(r).toEqual({
            kind: 'open',
            program: 'xdg-open',
            url: HERE,
            lines: ['Opening GameSlate in your browser to set up this PC.'],
        });
    });

    it('PAIRING-48, FIRSTRUN-02: the address is localhost and the port, never a .local name, an IP or https, with no path, query or fragment', () => {
        const r = installOpening(facts({ shareLink: LINK }));
        expect(r.kind === 'open' && r.url).toBe(HERE);
        for (const port of [1, 4310, 65535]) {
            const open = installOpening(facts({ port }));
            const url = new URL(open.kind === 'open' ? open.url : 'x:');
            expect([
                url.protocol,
                url.hostname,
                url.port,
                url.pathname,
                url.search,
                url.hash,
            ]).toEqual(['http:', 'localhost', String(port), '/', '', '']);
        }
    });

    it('PAIRING-48: a port that is no port opens nothing', () => {
        for (const port of [0, -1, 70000, 4310.5, NaN]) {
            expect(installOpening(facts({ port })).kind).toBe('print');
        }
    });

    it.each(['pc', 'device'] as const)(
        'PAIRING-49: with a primary device (%s) it opens nothing and says the PC is set up, with the page’s address',
        main => {
            const r = installOpening(facts({ main }));
            expect(r).toEqual({
                kind: 'print',
                lines: ['This PC is already set up.', `Open GameSlate: ${HERE}`],
            });
        },
    );

    it('PAIRING-49: a primary device it cannot read is not taken for none: nothing is opened', () => {
        const text = printed(facts({ main: 'unknown' }));
        expect(text).toContain('nothing was opened');
        expect(text).toContain(HERE);
    });
});

describe('when the install prints the link instead (PAIRING-52)', () => {
    const SSH = { SSH_CONNECTION: '10.0.0.2 5555 10.0.0.9 22', DISPLAY: 'localhost:10.0' };

    it.each([
        ['an SSH install, whatever DISPLAY says', { env: SSH }],
        ['no DISPLAY and no WAYLAND_DISPLAY', { env: {} }],
    ] satisfies [string, Partial<InstallFacts>][])(
        'PAIRING-52: %s opens nothing and says so, once, with this PC’s link',
        (_why, over) => {
            const text = printed(facts(over));
            expect(text).toBe(
                `No screen to open GameSlate on from here, so nothing was opened. The first device to open GameSlate becomes its primary device. On this PC, open ${HERE} in its browser.`,
            );
        },
    );

    it('PAIRING-52: while other devices may connect, Share’s link is printed too, and only then', () => {
        const text = printed(facts({ env: SSH, shareLink: LINK }));
        expect(text).toBe(
            `No screen to open GameSlate on from here, so nothing was opened. The first device to open GameSlate becomes its primary device. On this PC, open ${HERE} in its browser; on another device, open ${LINK}.`,
        );
        expect(printed(facts({ env: SSH }))).not.toContain('another device');
    });

    it('PAIRING-52: an Os that has no opener prints the same, naming what is missing', () => {
        const noOpener: OsDesktop = {
            ...linuxDesktop,
            pageOpener: () => {
                throw new Error('SystemRoot is not set');
            },
        };
        const text = printed(facts({ desktop: noOpener }));
        expect(text).toContain('nothing was opened');
        expect(text).toContain("couldn't find the program that opens a page");
        expect(text).toContain(HERE);
        expect(text).not.toContain('SystemRoot');
    });

    it('PAIRING-52: the printed lines hold no secret: only the PC’s page and Share’s link', () => {
        const text = printed(facts({ env: SSH, shareLink: LINK }));
        expect(text.match(/https?:\/\/[^\s;]+/g)).toEqual([HERE, `${LINK}.`]);
        expect(text).not.toMatch(/[?#]/);
    });
});

describe('PAIRING-54: never while a game runs', () => {
    it('opens nothing and prints the lines, naming the game as the reason', () => {
        const text = printed(facts({ gameRunning: true, shareLink: LINK }));
        expect(text).toContain('A game is running, so nothing was opened.');
        expect(text).toContain('The first device to open GameSlate becomes its primary device.');
        expect(text).toContain(HERE);
        expect(text).toContain(LINK);
    });
});

describe('PAIRING-58: never elevated', () => {
    it('uid 0 opens nothing and claims nothing', () => {
        expect(installOpening(facts({ uid: 0, settingsOwner: 0 })).kind).toBe('print');
        expect(printed(facts({ uid: 0, settingsOwner: 0 }))).toContain('administrator');
    });

    it('a settings folder owned by another account than the session’s opens nothing', () => {
        const text = printed(facts({ uid: 1000, settingsOwner: 0 }));
        expect(text).toContain("isn't the account");
        expect(text).toContain(HERE);
    });

    it('a session the OS says is elevated (sudo, pkexec) opens nothing', () => {
        expect(installOpening(facts({ env: { ...DESKTOP, ELEVATED: '1' } })).kind).toBe('print');
    });

    it('a Windows administrator’s elevated token opens nothing, and a plain one does', () => {
        const env = { SystemRoot: 'C:\\WINDOWS' };
        const elevated = windowsDesktop(true);
        const plain = windowsDesktop(false);
        expect(
            installOpening(
                facts({ env, desktop: elevated, uid: undefined, settingsOwner: undefined }),
            ).kind,
        ).toBe('print');
        const open = installOpening(
            facts({ env, desktop: plain, uid: undefined, settingsOwner: undefined }),
        );
        expect(open).toMatchObject({
            kind: 'open',
            program: 'C:\\WINDOWS\\explorer.exe',
            url: HERE,
        });
    });

    it('a settings folder whose owner can’t be read opens nothing (no owner to match)', () => {
        expect(installOpening(facts({ settingsOwner: null })).kind).toBe('print');
    });
});

describe("the Steam shortcut's page says PAIRING-52's words (PAIRING-65)", () => {
    it('PAIRING-65, 52: with the Share link, or without it, it is the sentence the install prints with no screen', () => {
        for (const shareLink of [null, LINK]) {
            expect(noScreenSentence(PORT, shareLink)).toBe(printed(facts({ env: {}, shareLink })));
        }
        expect(noScreenSentence(PORT, LINK)).toBe(
            `No screen to open GameSlate on from here, so nothing was opened. The first device to open GameSlate becomes its primary device. On this PC, open ${HERE} in its browser; on another device, open ${LINK}.`,
        );
    });
});

describe('runInstallOpen asks the running GameSlate and opens through the OS’s opener', () => {
    const NETWORK_OFF = { lan: false };
    function copy(
        over: { pairing?: unknown; health?: unknown; network?: unknown; down?: boolean } = {},
    ) {
        const answers: Record<string, unknown> = {
            '/api/pairing': over.pairing ?? { asker: 'pc', devices: [], pending: [], main: 'none' },
            '/healthz': over.health ?? { ok: true, activeGameId: null, seq: 0 },
            '/api/network': over.network ?? NETWORK_OFF,
        };
        const fetch = vi.fn((url: URL | string) => {
            if (over.down) return Promise.reject(new Error('connect ECONNREFUSED'));
            const body = answers[new URL(url).pathname];
            return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
        });
        const lines: string[] = [];
        const open = vi.fn((_program: string, _url: string) => Promise.resolve(true));
        return {
            lines,
            open,
            fetch,
            io: {
                fetch: fetch as unknown as typeof globalThis.fetch,
                say: (l: string) => void lines.push(l),
                open,
                env: DESKTOP,
                desktop: linuxDesktop,
                uid: 1000,
                settingsOwner: 1000,
            },
        };
    }

    it('PAIRING-47, 53: with no primary device and no game it hands the opener the one address, once, and exits 0', async () => {
        const c = copy();
        expect(await runInstallOpen(PORT, c.io)).toBe(0);
        expect(c.open).toHaveBeenCalledTimes(1);
        expect(c.open).toHaveBeenCalledWith('xdg-open', HERE);
        expect(c.lines).toEqual(['Opening GameSlate in your browser to set up this PC.']);
    });

    it('PAIRING-49: a PC with a primary device is asked nothing more and opened nothing', async () => {
        const c = copy({ pairing: { asker: 'pc', devices: [], pending: [], main: 'device' } });
        expect(await runInstallOpen(PORT, c.io)).toBe(0);
        expect(c.open).not.toHaveBeenCalled();
        expect(c.lines[0]).toBe('This PC is already set up.');
    });

    it('PAIRING-54: a running game (the daemon’s own answer) opens nothing, however hostile the id', async () => {
        for (const id of ['oot', '', "'; rm -rf ~ #", 'x'.repeat(10_000)]) {
            const c = copy({ health: { ok: true, activeGameId: id, seq: 1 } });
            expect(await runInstallOpen(PORT, c.io)).toBe(0);
            expect(c.open).not.toHaveBeenCalled();
            expect(c.lines.join('\n')).toContain('A game is running');
            expect(c.lines.join('\n')).not.toContain(id.slice(0, 20) || '\u0000');
        }
    });

    it('PAIRING-52: while other devices may connect, Share’s link is in what it prints', async () => {
        const c = copy({
            health: { ok: true, activeGameId: 'g', seq: 1 },
            network: {
                lan: true,
                link: LINK,
                addressLink: null,
                secureLink: 'https://chimeraos.local:4310/',
                authority: {
                    fingerprint:
                        'AAAA BBBB CCCC DDDD EEEE FFFF 0000 1111 2222 3333 4444 5555 6666 7777 8888 9999',
                    validUntil: '2046-12-13',
                    endsEarly: false,
                },
                checkProblem: null,
                fixed: true,
                pcOs: 'other',
                here: true,
                problem: null,
            },
        });
        await runInstallOpen(PORT, c.io);
        expect(c.lines.join('\n')).toContain(`on another device, open ${LINK}`);
    });

    it('PAIRING-53: an opener that fails is not an install failure: it prints the lines, naming what failed in its own words, never the opener’s output', async () => {
        const c = copy();
        c.open.mockRejectedValue(
            new Error('xdg-open: no method available for opening http://x/ SECRET'),
        );
        expect(await runInstallOpen(PORT, c.io)).toBe(0);
        const text = c.lines.join('\n');
        expect(text).toContain('nothing was opened');
        expect(text).toContain("couldn't start the program that opens a page");
        expect(text).toContain(HERE);
        expect(text).not.toContain('SECRET');
    });

    it('PAIRING-53: an opener that reports it did not start is the same', async () => {
        const c = copy();
        c.open.mockResolvedValue(false);
        expect(await runInstallOpen(PORT, c.io)).toBe(0);
        expect(c.lines.join('\n')).toContain('nothing was opened');
    });

    it('PAIRING-52: an SSH install prints and never calls the opener', async () => {
        const c = copy();
        c.io.env = { SSH_CONNECTION: 'a b c d', DISPLAY: ':0' };
        expect(await runInstallOpen(PORT, c.io)).toBe(0);
        expect(c.open).not.toHaveBeenCalled();
    });

    it('PAIRING-49: answers it cannot read open nothing (a GameSlate of another version, or another program on the port)', async () => {
        for (const over of [
            { pairing: { asker: 'pc', devices: [], pending: [] } },
            { pairing: { main: 'maybe' } },
            { pairing: 'text' },
            { health: { ok: true } },
            { health: { activeGameId: 7 } },
        ]) {
            const c = copy(over);
            expect(await runInstallOpen(PORT, c.io)).toBe(0);
            expect(c.open).not.toHaveBeenCalled();
            expect(c.lines.join('\n')).toContain('nothing was opened');
        }
    });

    it('PAIRING-55, FIRSTRUN-02: it only asks (GET) and never posts: a claim is a device’s own load, and the network is never turned on', async () => {
        const c = copy();
        await runInstallOpen(PORT, c.io);
        for (const [, init] of c.fetch.mock.calls as unknown as [
            unknown,
            RequestInit | undefined,
        ][]) {
            expect(init?.method ?? 'GET').toBe('GET');
        }
        expect(c.fetch.mock.calls.every(([u]) => !String(u).includes('claim'))).toBe(true);
    });

    it('PAIRING-55: nothing but loopback is asked, and no secret is in what is printed or opened', async () => {
        const c = copy();
        await runInstallOpen(PORT, c.io);
        for (const [u] of c.fetch.mock.calls) expect(new URL(String(u)).hostname).toBe('localhost');
        expect(JSON.stringify([c.lines, c.open.mock.calls])).not.toMatch(/token|secret|code=/i);
    });

    it('no GameSlate answering says so and exits 1', async () => {
        const c = copy({ down: true });
        expect(await runInstallOpen(PORT, c.io)).toBe(1);
        expect(c.open).not.toHaveBeenCalled();
        expect(c.lines.join('\n')).toContain("isn't running");
    });
});

describe('PAIRING-47: against a started daemon, with nothing stubbed', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-install-open-'));
    const daemon = new GameSlateDaemon({
        port: 0,
        webDistDir: dir,
        configDir: dir,
        ipcSocketPath: null,
        network: { saved: false, fixed: false },
    });
    beforeAll(() => daemon.start());
    afterAll(async () => {
        await daemon.stop();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    it('PAIRING-47: a fresh daemon says it has no primary device, so the opener is handed its page', async () => {
        const lines: string[] = [];
        const open = vi.fn((_program: string, _url: string) => Promise.resolve(true));
        const code = await runInstallOpen(daemon.port, {
            fetch,
            say: l => void lines.push(l),
            open,
            env: DESKTOP,
            desktop: linuxDesktop,
            uid: 1000,
            settingsOwner: 1000,
        });
        expect(lines).toEqual(['Opening GameSlate in your browser to set up this PC.']);
        expect(open).toHaveBeenCalledWith('xdg-open', `http://localhost:${daemon.port}/`);
        expect(code).toBe(0);
    });
});

describe('PAIRING-58: an OS that can’t say whether it is elevated', () => {
    it('opens nothing and prints the lines, instead of throwing', () => {
        const windowsWithoutSystemRoot: OsDesktop = {
            ...linuxDesktop,
            elevated: () => {
                throw new Error('SystemRoot is not set, so fltmc.exe could not be found');
            },
        };
        const text = printed(facts({ desktop: windowsWithoutSystemRoot }));
        expect(text).toContain('nothing was opened');
        expect(text).toContain(HERE);
        expect(text).not.toContain('SystemRoot');
    });
});
