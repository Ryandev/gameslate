import { describe, expect, it, vi } from 'vitest';
import { runPairing, type PairingRunIo } from './cli.js';
import { FACTORY_RESET_DONE } from './factory-reset-words.js';

/* `mabel pairing` against a stand-in for the running Mabel (PAIRING-10, 18). */

/* what Linux says (LINUXINSTALL-80); the Windows one is held in cli/mabel-command.test.ts */
const COMMAND = '~/.local/bin/mabel';

const CODE = {
    id: 'c1',
    link: 'https://chimeraos.local:4310/#pair=AAAAAAAAAAAAAAAAAAAAAA',
    shortCode: '1234 5678',
    landingLink: 'http://chimeraos.local:4310/',
    expiresInS: 900,
};
const RESET = { asker: 'pc', devices: [], pending: [], main: 'none' };

function io(answers: Record<string, { status: number; body: unknown }>, typed = '') {
    const lines: string[] = [];
    const asked: string[] = [];
    const fetch = vi.fn((url: URL | string, _init?: RequestInit) => {
        const route = new URL(url).pathname;
        const answer = answers[route];
        if (answer === undefined) return Promise.reject(new Error('connect ECONNREFUSED'));
        return Promise.resolve(
            new Response(JSON.stringify(answer.body), { status: answer.status }),
        );
    });
    const afterReset = vi.fn(() => Promise.resolve());
    const deps: PairingRunIo = {
        fetch: fetch as unknown as typeof globalThis.fetch,
        ask: q => {
            asked.push(q);
            return Promise.resolve(typed);
        },
        say: line => lines.push(line),
        command: COMMAND,
        afterReset,
    };
    return { deps, lines, asked, fetch, afterReset };
}

describe('mabel pairing', () => {
    it("PAIRING-10, 75: adds a device through this computer's loopback, and prints the landing link, then the code's link and its short code", async () => {
        const t = io({ '/api/pairing/add': { status: 200, body: CODE } });
        expect(await runPairing([], 4310, t.deps)).toBe(0);
        expect(String(t.fetch.mock.calls[0]?.[0])).toBe('http://localhost:4310/api/pairing/add');
        expect(t.lines.join('\n')).toContain(`open ${CODE.landingLink} and follow the steps`);
        expect(t.lines.join('\n')).toContain(`Then open this link on it: ${CODE.link}`);
        expect(t.lines[0]).toContain('for 15 minutes');
        expect(t.lines.join('\n')).toContain('type this code: 1234 5678');
    });

    it("says Mabel's own refusal, or that nothing answered", async () => {
        const refused = io({
            '/api/pairing/add': {
                status: 409,
                body: { error: 'Turn on "Let other devices on this network connect" first.' },
            },
        });
        expect(await runPairing([], 4310, refused.deps)).toBe(1);
        expect(refused.lines).toEqual([
            'Turn on "Let other devices on this network connect" first.',
        ]);
        const down = io({});
        expect(await runPairing([], 4310, down.deps)).toBe(1);
        expect(down.lines[0]).toMatch(
            /didn't answer on this computer's port 4310: connect ECONNREFUSED/,
        );
    });

    it('PAIRING-18: reset asks y/N first, and does nothing on no', async () => {
        const no = io({ '/api/pairing/reset': { status: 200, body: RESET } }, 'n');
        expect(await runPairing(['reset'], 4310, no.deps)).toBe(1);
        expect(no.asked).toEqual([
            'Factory reset Mabel? Every device is removed, including the primary one. The next device to open Mabel becomes the primary device. [y/N] ',
        ]);
        expect(no.fetch).not.toHaveBeenCalled();
        const yes = io({ '/api/pairing/reset': { status: 200, body: RESET } }, 'y');
        expect(await runPairing(['reset'], 4310, yes.deps)).toBe(0);
        expect(yes.fetch).toHaveBeenCalledTimes(1);
    });

    it('PAIRING-18: reset --yes asks nothing', async () => {
        const t = io({ '/api/pairing/reset': { status: 200, body: RESET } });
        expect(await runPairing(['reset', '--yes'], 4310, t.deps)).toBe(0);
        expect(t.asked).toEqual([]);
        expect(t.lines).toEqual([
            'Mabel was reset. Every device is removed, including the primary one. The next device to open Mabel becomes the primary device.',
        ]);
    });

    it('PAIRING-65: once a reset is written the command opens the PC’s page (or says its link), once, after saying it removed everyone', async () => {
        const t = io({ '/api/pairing/reset': { status: 200, body: RESET } }, 'y');
        t.afterReset.mockImplementation(() => {
            t.lines.push('opening');
            return Promise.resolve();
        });
        expect(await runPairing(['reset'], 4310, t.deps)).toBe(0);
        expect(t.afterReset).toHaveBeenCalledTimes(1);
        expect(t.lines).toEqual([FACTORY_RESET_DONE, 'opening']);
    });

    it.each([
        ['is answered no', io({ '/api/pairing/reset': { status: 200, body: RESET } }, 'n')],
        ['fails', io({ '/api/pairing/reset': { status: 500, body: { error: 'EPERM' } } }, 'y')],
        ['is refused', io({ '/api/pairing/reset': { status: 403, body: { error: 'no' } } }, 'y')],
        ['is not answered', io({}, 'y')],
        [
            'is taken for another asker',
            io(
                {
                    '/api/pairing/reset': {
                        status: 200,
                        body: { asker: 'unpaired', hasMain: false },
                    },
                },
                'y',
            ),
        ],
    ])('PAIRING-65: a reset that %s opens nothing', async (_what, t) => {
        expect(await runPairing(['reset'], 4310, t.deps)).toBe(1);
        expect(t.afterReset).not.toHaveBeenCalled();
    });

    it('PAIRING-65: adding a device opens nothing', async () => {
        const t = io({ '/api/pairing/add': { status: 200, body: CODE } });
        await runPairing([], 4310, t.deps);
        expect(t.afterReset).not.toHaveBeenCalled();
    });

    it('anything else prints the usage and exits 2', async () => {
        const t = io({});
        expect(await runPairing(['bogus'], 4310, t.deps)).toBe(2);
        expect(t.lines[0]).toMatch(/^Usage: ~\/\.local\/bin\/mabel pairing/);
    });

    describe('the primary device (PAIRING-79)', () => {
        const seen = new Date(2026, 11, 28, 21, 5).getTime();
        const view = (main: 'device' | 'pc' | 'none') => ({
            asker: 'pc',
            pending: [],
            main,
            devices: [
                {
                    id: 'aaaaaaaaaaaaaaaa',
                    name: 'iPad · Safari',
                    lastSeen: seen,
                    connected: false,
                    main: main === 'device',
                },
                {
                    id: 'bbbbbbbbbbbbbbbb',
                    name: 'iPad · Safari',
                    lastSeen: seen - 3_600_000,
                    connected: true,
                    main: false,
                },
            ],
        });

        it('PAIRING-79: list prints each device with its name, last seen, whether it is the primary device, and its id', async () => {
            const t = io({ '/api/pairing': { status: 200, body: view('device') } });
            expect(await runPairing(['list'], 4310, t.deps)).toBe(0);
            expect(t.lines).toEqual([
                '2 paired devices:',
                '  aaaaaaaaaaaaaaaa  iPad · Safari  last seen 2026-12-28 21:05  primary device',
                '  bbbbbbbbbbbbbbbb  iPad · Safari  last seen 2026-12-28 20:05',
            ]);
        });

        it('PAIRING-79: main with no id prints that list and the way to choose', async () => {
            const t = io({ '/api/pairing': { status: 200, body: view('device') } });
            expect(await runPairing(['main'], 4310, t.deps)).toBe(0);
            expect(t.lines[0]).toBe('2 paired devices:');
            expect(t.lines.at(-1)).toBe(
                'Make one the primary device with: ~/.local/bin/mabel pairing main <id>',
            );
            expect(t.fetch).toHaveBeenCalledTimes(1);
        });

        it('PAIRING-79: main <id> asks first, with the name and when it was last seen, and does nothing on no', async () => {
            const t = io(
                {
                    '/api/pairing': { status: 200, body: view('device') },
                    '/api/pairing/main': {
                        status: 200,
                        body: { view: view('device'), before: null },
                    },
                },
                'n',
            );
            expect(await runPairing(['main', 'bbbbbbbbbbbbbbbb'], 4310, t.deps)).toBe(1);
            expect(t.asked).toEqual([
                'Make iPad · Safari (last seen 2026-12-28 20:05) the primary device? iPad · Safari stays paired but is no longer the primary device. [y/N] ',
            ]);
            expect(t.fetch.mock.calls.map(([u]) => new URL(String(u)).pathname)).toEqual([
                '/api/pairing',
            ]);
        });

        it('PAIRING-79: main <id> --yes asks nothing and posts the id to the PC', async () => {
            const t = io({
                '/api/pairing': { status: 200, body: view('pc') },
                '/api/pairing/main': { status: 200, body: { view: view('device'), before: null } },
            });
            expect(await runPairing(['main', 'bbbbbbbbbbbbbbbb', '--yes'], 4310, t.deps)).toBe(0);
            expect(t.asked).toEqual([]);
            const post = t.fetch.mock.calls.find(
                ([u]) => new URL(String(u)).pathname === '/api/pairing/main',
            );
            expect(post?.[1]).toMatchObject({
                method: 'POST',
                body: JSON.stringify({ id: 'bbbbbbbbbbbbbbbb' }),
            });
            expect(t.lines.join('\n')).toContain('is the primary device now');
        });

        it('PAIRING-139: a typed name is in quotes with the guess after it, in the list and in the question', async () => {
            const base = view('device');
            const named = {
                ...base,
                devices: base.devices.map((d, i) => ({
                    ...d,
                    givenName: i === 0 ? 'Joshua’s iPad' : 'The PC',
                })),
            };
            const t = io({ '/api/pairing': { status: 200, body: named } }, 'n');
            await runPairing(['list'], 4310, t.deps);
            expect(t.lines[1]).toBe(
                '  aaaaaaaaaaaaaaaa  "Joshua’s iPad" (iPad · Safari)  last seen 2026-12-28 21:05  primary device',
            );
            await runPairing(['main', 'bbbbbbbbbbbbbbbb'], 4310, t.deps);
            expect(t.asked).toEqual([
                'Make "The PC" (iPad · Safari) (last seen 2026-12-28 20:05) the primary device? "Joshua’s iPad" (iPad · Safari) stays paired but is no longer the primary device. [y/N] ',
            ]);
            await runPairing(['main', 'aaaaaaaaaaaaaaaa'], 4310, t.deps);
            expect(t.lines.at(-1)).toBe(
                '"Joshua’s iPad" (iPad · Safari) is already the primary device.',
            );
        });

        it('PAIRING-139: a quote in a typed name is escaped, so it can’t end the quotes and pass its own words for the guess', async () => {
            const base = view('device');
            const typed = 'PC" (this PC) \\';
            const devices = base.devices.map(d => ({ ...d, givenName: typed }));
            const t = io({ '/api/pairing': { status: 200, body: { ...base, devices } } }, 'n');
            await runPairing(['list'], 4310, t.deps);
            expect(t.lines[1]).toContain('  "PC\\" (this PC) \\\\" (iPad · Safari)  last seen');
        });

        it('PAIRING-112: main <id> for the device that already is the primary device says so at once, asks nothing and posts nothing', async () => {
            const t = io({ '/api/pairing': { status: 200, body: view('device') } }, 'y');
            expect(await runPairing(['main', 'aaaaaaaaaaaaaaaa'], 4310, t.deps)).toBe(0);
            expect(t.asked).toEqual([]);
            expect(t.lines).toEqual(['iPad · Safari is already the primary device.']);
            expect(t.fetch.mock.calls.map(([u]) => new URL(String(u)).pathname)).toEqual([
                '/api/pairing',
            ]);
        });

        it("PAIRING-79: an id that isn't paired, or the PC's refusal, is said and exits 1", async () => {
            const none = io({ '/api/pairing': { status: 200, body: view('device') } }, 'y');
            expect(await runPairing(['main', 'cccccccccccccccc'], 4310, none.deps)).toBe(1);
            expect(none.lines).toEqual([
                "No paired device has the id cccccccccccccccc: see '~/.local/bin/mabel pairing list'.",
            ]);
            const refused = io(
                {
                    '/api/pairing': { status: 200, body: view('device') },
                    '/api/pairing/main': {
                        status: 404,
                        body: { error: "That device isn't paired any more." },
                    },
                },
                'y',
            );
            expect(await runPairing(['main', 'bbbbbbbbbbbbbbbb'], 4310, refused.deps)).toBe(1);
            expect(refused.lines).toEqual(["That device isn't paired any more."]);
        });
    });
});
