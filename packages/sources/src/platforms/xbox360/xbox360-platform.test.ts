import { describe, expect, it } from 'vitest';
import { createXbox360Platform } from './xbox360-platform.js';
import { FAKE_BUILD_ID, fakeXbox360Iso, fakeXexHeader } from './testing/xbox360-fakes.js';

const XENIA = 'Z:\\home\\user\\Emulation\\roms\\xbox360\\xenia_canary.exe';

function platformWith(files: Record<string, Uint8Array>) {
    return createXbox360Platform({
        readAt: (p, offset, n) => files[p]?.slice(offset, offset + n) ?? null,
    });
}

describe('the Xbox 360 platform', () => {
    const platform = platformWith({ '/roms/game.iso': fakeXbox360Iso() });

    it.each([
        ['Xenia Canary under Wine', XENIA],
        ['Xenia, by a Unix path', '/opt/xenia/xenia.exe'],
        ['Xenia resolved against a working folder', `/home/user/${XENIA}`],
    ])('SETTINGS-61: reads the disc from %s’s own command line', (_, program) => {
        expect(platform.identify([program, '/roms/game.iso'])?.buildId).toBe(FAKE_BUILD_ID);
    });

    it('reads an image named alone, as drive names one, and not one beside another program', () => {
        expect(platform.identify(['/roms/game.iso'])?.buildId).toBe(FAKE_BUILD_ID);
        expect(platform.identify(['/roms/game.iso', '/roms/game.iso'])).toBeNull();
    });

    it.each([
        [
            'the shell running the launcher',
            ['/usr/bin/bash', '/home/user/xenia.sh', '/roms/game.iso'],
        ],
        ['Proton', ['python3', '/proton', 'waitforexitandrun', XENIA, '/roms/game.iso']],
        ["Steam's start helper", ['c:\\windows\\system32\\steam.exe', XENIA, '/roms/game.iso']],
        [
            'a launcher named after Xenia',
            ['Z:\\xenia\\xenia_canary_launcher.exe', '/roms/game.iso'],
        ],
        ['a backup of Xenia', ['/opt/xenia/xenia_canary.exe.bak', '/roms/game.iso']],
    ])("SETTINGS-61: doesn't take %s, which names the disc too, for Xenia", (_, args) => {
        expect(platform.identify(args)).toBeNull();
    });

    it('passes over an image that is not an Xbox disc', () => {
        const p = platformWith({ '/roms/other.iso': new Uint8Array(0x20000) });
        expect(p.identify([XENIA, '/roms/other.iso'])).toBeNull();
    });

    it.each([
        ['is not there', '/home/user/secret/gone.iso', "it isn't there (gone.iso)"],
        [
            'is given by its Windows path',
            '/home/user/Z:\\home\\user\\secret\\game.iso',
            'it was given by its Windows path, which is not read yet (game.iso)',
        ],
    ])("SETTINGS-61: says a disc on Xenia's command line that %s, by its name", (_, disc, why) => {
        expect(() => platform.identify([XENIA, disc])).toThrow(
            `an Xbox 360 disc on the command line couldn't be read: ${why}`,
        );
    });

    it("SETTINGS-61: says a disc it may not read by the error's code, never Node's message with its folders", () => {
        const p = createXbox360Platform({
            readAt: () => {
                throw Object.assign(
                    new Error("EACCES: permission denied, open '/home/user/secret/game.iso'"),
                    { code: 'EACCES' },
                );
            },
        });
        expect(() => p.identify([XENIA, '/home/user/secret/game.iso'])).toThrow(
            /^an Xbox 360 disc on the command line couldn't be read: EACCES \(game\.iso\)$/,
        );
    });

    it("SETTINGS-61: says a disc it can't name by its file's name, never its folders", () => {
        const p = platformWith({
            '/home/user/games/secret/game.iso': fakeXbox360Iso([
                { name: 'default.xex', bytes: fakeXexHeader({ withoutExecutionInfo: true }) },
            ]),
        });
        const error = (() => {
            try {
                p.identify([XENIA, '/home/user/games/secret/game.iso']);
            } catch (e) {
                return e instanceof Error ? e.message : String(e);
            }
            return 'no error';
        })();
        expect(error).toBe(
            "an Xbox 360 disc on the command line couldn't be read: an XEX2 header without execution info (no title id) (game.iso)",
        );
    });

    it('says which disc of a game a plugin has not verified, and stays quiet about other games', () => {
        const image = platform.identify([XENIA, '/roms/game.iso']);
        expect(image?.unverifiedRevision(['54455354.11111111'])).toBe(
            `54455354 (buildId ${FAKE_BUILD_ID} not in verified offset table)`,
        );
        expect(image?.unverifiedRevision(['4D530123.11111111'])).toBeNull();
    });
});
