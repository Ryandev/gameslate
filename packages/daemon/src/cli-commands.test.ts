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

describe('the links printed by status and at start', () => {
    it('SETTINGS-22: come with the notice that anyone on the network can use them', () => {
        const lines = linkLines({
            lanUrl: 'http://192.168.1.20:4310/',
            mdnsUrl: 'http://pc.local:4310/',
        });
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
    const urls = {
        lanUrl: 'http://192.168.1.23:4310/',
        mdnsUrl: 'http://gameslate-laptop.local:4310/',
    };

    it("WINDOWS-13: the launcher's ask opens the daemon's own network link, by Windows' own opener", () => {
        expect(pageToOpen({ GAMESLATE_OPEN_PAGE: '1' }, urls, 'win32', false)).toEqual({
            program: 'explorer.exe',
            url: 'http://192.168.1.23:4310/',
        });
        expect(
            pageToOpen({ GAMESLATE_OPEN_PAGE: '1' }, { ...urls, lanUrl: null }, 'win32', false)
                ?.url,
        ).toBe('http://gameslate-laptop.local:4310/');
        expect(pageToOpen({}, urls, 'win32', true)).toBe(null);
        expect(pageToOpen({ GAMESLATE_OPEN_PAGE: '0' }, urls, 'linux', true)).toBe(null);
    });

    it("TRAY-07: GameSlate.cmd's first-run ask opens the page only on the start that made GameSlate's settings", () => {
        expect(pageToOpen({ GAMESLATE_OPEN_PAGE: 'first-run' }, urls, 'win32', true)).toEqual({
            program: 'explorer.exe',
            url: 'http://192.168.1.23:4310/',
        });
        expect(pageToOpen({ GAMESLATE_OPEN_PAGE: 'first-run' }, urls, 'win32', false)).toBe(null);
    });
});
