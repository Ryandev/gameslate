import { osFor } from '@mabelguide/sources';
import { describe, expect, it } from 'vitest';
import { SECURITY_NOTICE, type NetworkAccessResponse, type PairingView } from '@mabelguide/sdk';
import {
    commandOf,
    pageFor,
    pageToOpen,
    startupNotices,
    statusLines,
    usageFor,
} from './commands.js';

/* what Linux says (LINUXINSTALL-80); the Windows one is held in cli/mabel-command.test.ts */
const COMMAND = '~/.local/bin/mabel';

describe('mabel <command>', () => {
    it.each([
        [[], 'daemon'],
        [['daemon'], 'daemon'],
        [['status'], 'status'],
        [['open'], 'open'],
        [['certificate', 'reset'], 'certificate'],
        [['run', '--', 'retroarch'], 'run'],
        [['extract-assets', 'doom'], 'extract-assets'],
        [['drive', 'peek'], 'drive'],
    ])('%j runs %s', (args, command) => {
        expect(commandOf(args, COMMAND)).toBe(command);
    });

    it('an unknown command exits 2 with the usage, and never starts a daemon', () => {
        expect(commandOf(['stauts'], COMMAND)).toEqual({
            exit: 2,
            message: `Unknown command "stauts".\n${usageFor(COMMAND)}`,
        });
    });

    it('LINUXINSTALL-80: the usage names the command it was given, and no bare `mabel`', () => {
        expect(usageFor(COMMAND)).toContain(`Usage: ${COMMAND} [command]`);
        expect(usageFor(COMMAND)).toContain(`(${COMMAND} drive --help)`);
        expect(usageFor('"C:\\Mabel\\app\\Mabel.exe"')).toContain(
            'Usage: "C:\\Mabel\\app\\Mabel.exe" [command]',
        );
        expect(usageFor(COMMAND)).not.toMatch(/(?<![\w/.@-])mabel\s+[a-z[-]/);
    });

    it('PAIRING-18: the old `pair` names `mabel pairing` and `mabel pairing reset`', () => {
        const result = commandOf(['pair'], COMMAND);
        expect(result).toMatchObject({ exit: 2 });
        expect(typeof result === 'string' ? '' : result.message).toBe(
            `\`${COMMAND} pairing\` adds a device, and \`${COMMAND} pairing reset\` removes them all.`,
        );
        expect(commandOf(['pairing'], COMMAND)).toBe('pairing');
    });
});

const OFF: NetworkAccessResponse = {
    lan: false,
    link: null,
    fixed: false,
    pcOs: 'other',
    here: true,
    problem: null,
};
const FINGERPRINT = Array.from({ length: 16 }, (_, i) =>
    (0xa0b0 + i).toString(16).toUpperCase(),
).join(' ');
const AUTHORITY_CHECK = { fingerprint: FINGERPRINT, validUntil: '2046-12-13', endsEarly: false };
const ON: NetworkAccessResponse = {
    lan: true,
    link: 'http://chimeraos.local:4310/',
    addressLink: 'http://192.168.1.250:4310/',
    secureLink: 'https://chimeraos.local:4310/',
    authority: AUTHORITY_CHECK,
    checkProblem: null,
    fixed: false,
    pcOs: 'other',
    here: true,
    problem: null,
};
const device = (id: string, main = false) => ({
    id,
    name: 'iPad · Safari',
    lastSeen: 0,
    connected: false,
    main,
});
const PC: PairingView = {
    asker: 'pc',
    devices: [device('a'), device('b')],
    pending: [{ id: 'c', expiresInS: 120 }],
    main: 'pc',
};

describe('the lines printed by status and at start', () => {
    it("NETWORK-12: while other devices can't connect, this computer's link and where the switch is, no phone link", () => {
        const lines = statusLines(OFF, PC, 4310, COMMAND).join('\n');
        expect(lines).toContain('Open on this computer: http://localhost:4310/');
        expect(lines).toContain('Settings → Share with another device');
        expect(lines).not.toContain('chimeraos.local');
        expect(lines).not.toContain('SHA-256');
    });

    it("PAIRING-20: the landing link, the address under it, the secure app, Mabel's certificate and the devices", () => {
        expect(statusLines(ON, PC, 4310, COMMAND).slice(0, 5)).toEqual([
            '  Set up a phone or tablet: http://chimeraos.local:4310/',
            "  If that doesn't open: http://192.168.1.250:4310/",
            '  The secure app: https://chimeraos.local:4310/',
            `  Mabel's certificate: SHA-256 ${FINGERPRINT}, valid until 2046-12-13`,
            "  Primary device: this PC's own browser",
        ]);
        expect(statusLines(ON, PC, 4310, COMMAND)[5]).toBe('  2 paired, 1 pairing code waiting.');
        const none = statusLines(
            { ...ON, addressLink: null },
            { ...PC, pending: [] },
            4310,
            COMMAND,
        );
        expect(none.join('\n')).not.toContain("If that doesn't open");
        expect(none).toContain('  2 paired, 0 pairing codes waiting.');
    });

    it('PAIRING-64: names the primary device: none yet and how one becomes it, the PC, or a device by its core-made name', () => {
        const none: PairingView = { ...PC, main: 'none' };
        const word =
            'No primary device yet: the first device to open Mabel becomes it. Open http://localhost:4310/.';
        /* in both cases: with other devices let in, and without */
        expect(statusLines(ON, none, 4310, COMMAND)).toContain(`  ${word}`);
        expect(statusLines(OFF, none, 4310, COMMAND)).toContain(`  ${word}`);
        expect(statusLines(ON, PC, 4310, COMMAND)).toContain(
            "  Primary device: this PC's own browser",
        );
        expect(statusLines(OFF, PC, 4310, COMMAND)).toContain(
            "  Primary device: this PC's own browser",
        );
        const phone: PairingView = {
            ...PC,
            main: 'device',
            devices: [device('a'), device('b', true)],
        };
        expect(statusLines(ON, phone, 4310, COMMAND)).toContain('  Primary device: iPad · Safari');
        const lines = statusLines(ON, phone, 4310, COMMAND).join('\n');
        expect(lines).not.toContain('manages devices');
        expect(lines).not.toContain('No primary device');
    });

    it('PAIRING-140: names the primary device by the guess alone: the start-up lines go to the PC’s log', () => {
        const named: PairingView = {
            ...PC,
            main: 'device',
            devices: [{ ...device('b', true), givenName: 'Joshua’s iPad' }],
        };
        for (const network of [ON, OFF]) {
            const lines = statusLines(network, named, 4310, COMMAND);
            expect(lines).toContain('  Primary device: iPad · Safari');
            expect(lines.join('\n')).not.toContain('Joshua');
        }
    });

    it('PAIRING-20: refuses an answer meant for another device, which carries no fingerprint', () => {
        expect(() => statusLines({ ...ON, authority: null }, PC, 4310, COMMAND)).toThrow(
            'Mabel didn’t take this as the PC itself.',
        );
        expect(() => statusLines(ON, { asker: 'unpaired', hasMain: true }, 4310, COMMAND)).toThrow(
            'Mabel didn’t take this as the PC itself.',
        );
    });

    it("PAIRING-39: says a failed minute check in the PC's words, and nothing while checks pass", () => {
        const words =
            "Mabel couldn't check this PC's secure address just now, so it keeps using https://chimeraos.local:4310/. It tries again every minute.";
        expect(statusLines({ ...ON, checkProblem: words }, PC, 4310, COMMAND)).toContain(
            `  ${words}`,
        );
        expect(statusLines(ON, PC, 4310, COMMAND).join('\n')).not.toContain("couldn't check");
    });

    it("PAIRING-35: say when Mabel's certificate ends before a new server certificate would, naming the command, and nothing while it doesn't", () => {
        const ending = { ...ON, authority: { ...AUTHORITY_CHECK, endsEarly: true } };
        const lines = statusLines(ending, PC, 4310, COMMAND);
        const line =
            "  Mabel's certificate ends on 2046-12-13, sooner than a new server certificate would: after that day no device can open the secure app. Make a new one with `~/.local/bin/mabel certificate reset` on this PC; every device then installs it again.";
        /* under the certificate's own line */
        expect(lines.indexOf(line)).toBe(
            lines.indexOf(`  Mabel's certificate: SHA-256 ${FINGERPRINT}, valid until 2046-12-13`) +
                1,
        );
        expect(statusLines(ON, PC, 4310, COMMAND).join('\n')).not.toContain('certificate reset');
    });

    it('PAIRING-21: come with what the connection protects and what it does not', () => {
        const lines = statusLines(ON, PC, 4310, COMMAND);
        expect(lines.at(-1)).toBe(`  ${SECURITY_NOTICE}`);
        /* the spec's words, written out: the one constant feeds Settings and these lines */
        expect(SECURITY_NOTICE).toBe(
            "The connection is encrypted. On a device that installed Mabel's certificate, your browser checks it's really your PC: if it warns about the certificate there again later, don't continue. On one that went past the warning instead, it can't: that keeps out other people on your Wi-Fi who are only looking, not someone set on getting in. Install the certificate only from your own Wi-Fi, and only on your own devices: a device that trusts it would trust any site the PC signs for. A device sees nothing of Mabel until you pair it on the PC; only a paired device can open it, change pins and notes, or install plugins and build maps. Your AI key is never sent to the PC.",
        );
    });

    it('PAIRING-23: an old MABEL_REQUIRE_TOKEN gets a line saying it does nothing', () => {
        expect(startupNotices({ MABEL_REQUIRE_TOKEN: '1' })).toEqual([
            "  MABEL_REQUIRE_TOKEN has no effect: devices are paired from Mabel's page on this PC (Settings → Share with another device).",
        ]);
        expect(startupNotices({})).toEqual([]);
    });

    it('TRAY-07: a MABEL_OPEN_PAGE that opens nothing is said at start', () => {
        for (const value of ['1', 'first-run', '0', '']) {
            expect(startupNotices({ MABEL_OPEN_PAGE: value })).toEqual([]);
        }
        expect(startupNotices({ MABEL_OPEN_PAGE: 'firstrun' })).toEqual([
            '  MABEL_OPEN_PAGE=firstrun opens nothing: it takes 1 (every start), first-run or 0.',
        ]);
    });
});

const WIN_ENV = { SystemRoot: 'C:\\WINDOWS' };

describe('pageFor', () => {
    it("OSDESK-01: asks the OS for the opener only when the page is opened, so a Windows with no SystemRoot still gives the page's link", () => {
        const page = pageFor(4310, osFor('win32').desktop, {});
        expect(page.url).toBe('http://localhost:4310/');
        expect(() => page.program).toThrow('SystemRoot is not set');
    });
});

describe('pageToOpen', () => {
    it("WINDOWS-13, NETWORK-11: the launcher's ask opens this computer's own link, by the system's opener", () => {
        expect(
            pageToOpen({ MABEL_OPEN_PAGE: '1', ...WIN_ENV }, 4310, osFor('win32').desktop, false),
        ).toEqual({
            program: 'C:\\WINDOWS\\explorer.exe',
            url: 'http://localhost:4310/',
        });
        expect(pageToOpen({ MABEL_OPEN_PAGE: '1' }, 4397, osFor('linux').desktop, false)).toEqual({
            program: 'xdg-open',
            url: 'http://localhost:4397/',
        });
        expect(pageToOpen({}, 4310, osFor('win32').desktop, true)).toBe(null);
        expect(pageToOpen({ MABEL_OPEN_PAGE: '0' }, 4310, osFor('linux').desktop, true)).toBe(null);
    });

    it("TRAY-07: Mabel.cmd's first-run ask opens the page only on the start that made Mabel's settings", () => {
        expect(
            pageToOpen(
                { MABEL_OPEN_PAGE: 'first-run', ...WIN_ENV },
                4310,
                osFor('win32').desktop,
                true,
            ),
        ).toEqual({
            program: 'C:\\WINDOWS\\explorer.exe',
            url: 'http://localhost:4310/',
        });
        expect(
            pageToOpen(
                { MABEL_OPEN_PAGE: 'first-run', ...WIN_ENV },
                4310,
                osFor('win32').desktop,
                false,
            ),
        ).toBe(null);
    });
});
