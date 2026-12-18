import { describe, expect, it } from 'vitest';
import { UNSECURED_NOTICE } from './access.js';
import { commandOf, linkLines, pageToOpen, startupNotices, USAGE } from './cli-commands.js';

describe('gameslate <command>', () => {
    it.each([
        [[], 'daemon'],
        [['daemon'], 'daemon'],
        [['status'], 'status'],
        [['open'], 'open'],
        [['run', '--', 'retroarch'], 'run'],
        [['extract-assets', 'doom'], 'extract-assets'],
        [['drive', 'peek'], 'drive'],
    ])('%j runs %s', (args, command) => {
        expect(commandOf(args)).toBe(command);
    });

    it('an unknown command exits 2 with the usage, and never starts a daemon', () => {
        expect(commandOf(['stauts'])).toEqual({
            exit: 2,
            message: `Unknown command "stauts".\n${USAGE}`,
        });
    });

    it('SETTINGS-23: `pair` says there is no pairing, and where the links are', () => {
        const result = commandOf(['pair']);
        expect(result).toMatchObject({ exit: 2 });
        expect(typeof result === 'string' ? '' : result.message).toMatch(
            /no pairing since 2026-12-12.*`gameslate status` prints the links/,
        );
    });
});

const URLS = { lanUrl: 'http://192.168.1.20:4310/', mdnsUrl: 'http://pc.local:4310/' };

describe('the links printed by status and at start', () => {
    it("NETWORK-12: while other devices can't connect, this computer's link and where the switch is, no phone link", () => {
        const lines = linkLines(URLS, false, 4310).join('\n');
        expect(lines).toContain('Open on this computer: http://localhost:4310/');
        expect(lines).toContain('Settings → Share with another device');
        expect(lines).not.toContain('192.168.1.20');
        expect(lines).not.toContain('pc.local');
    });

    it('SETTINGS-22: come with the notice that anyone on the network can use them', () => {
        const lines = linkLines(URLS, true, 4310);
        expect(lines.join('\n')).toContain('http://192.168.1.20:4310/');
        expect(lines.join('\n')).toContain('http://pc.local:4310/');
        expect(lines).toContain(`  ${UNSECURED_NOTICE}`);
        expect(UNSECURED_NOTICE).toContain(
            'change it (pins, plugins, map builds), and a plugin installed from here can read files on the PC.',
        );
    });

    it('SETTINGS-23: an old GAMESLATE_REQUIRE_TOKEN gets a line saying it does nothing', () => {
        expect(startupNotices({ GAMESLATE_REQUIRE_TOKEN: '1' })).toEqual([
            expect.stringMatching(/GAMESLATE_REQUIRE_TOKEN has no effect/),
        ]);
        expect(startupNotices({})).toEqual([]);
    });

    it('TRAY-07: a GAMESLATE_OPEN_PAGE that opens nothing is said at start', () => {
        for (const value of ['1', 'first-run', '0', '']) {
            expect(startupNotices({ GAMESLATE_OPEN_PAGE: value })).toEqual([]);
        }
        expect(startupNotices({ GAMESLATE_OPEN_PAGE: 'firstrun' })).toEqual([
            '  GAMESLATE_OPEN_PAGE=firstrun opens nothing: it takes 1 (every start), first-run or 0.',
        ]);
    });
});

describe('pageToOpen', () => {
    it("WINDOWS-13, NETWORK-11: the launcher's ask opens this computer's own link, by the system's opener", () => {
        expect(pageToOpen({ GAMESLATE_OPEN_PAGE: '1' }, 4310, 'win32', false)).toEqual({
            program: 'explorer.exe',
            url: 'http://localhost:4310/',
        });
        expect(pageToOpen({ GAMESLATE_OPEN_PAGE: '1' }, 4397, 'linux', false)).toEqual({
            program: 'xdg-open',
            url: 'http://localhost:4397/',
        });
        expect(pageToOpen({}, 4310, 'win32', true)).toBe(null);
        expect(pageToOpen({ GAMESLATE_OPEN_PAGE: '0' }, 4310, 'linux', true)).toBe(null);
    });

    it("TRAY-07: GameSlate.cmd's first-run ask opens the page only on the start that made GameSlate's settings", () => {
        expect(pageToOpen({ GAMESLATE_OPEN_PAGE: 'first-run' }, 4310, 'win32', true)).toEqual({
            program: 'explorer.exe',
            url: 'http://localhost:4310/',
        });
        expect(pageToOpen({ GAMESLATE_OPEN_PAGE: 'first-run' }, 4310, 'win32', false)).toBe(null);
    });
});
