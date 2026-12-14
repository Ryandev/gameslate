import { describe, expect, it } from 'vitest';
import { parseEnviron, rpcs3ConfigDir, rpcs3Hdd0 } from './rpcs3-folders.js';

const CONFIG = '/home/user/.config/rpcs3';

describe('rpcs3ConfigDir', () => {
    it('is under XDG_CONFIG_HOME when it is set', () => {
        expect(rpcs3ConfigDir({ XDG_CONFIG_HOME: '/home/user/conf' })).toBe(
            '/home/user/conf/rpcs3',
        );
    });

    it.each([
        [
            'under HOME when XDG_CONFIG_HOME is unset',
            { HOME: '/home/user' },
            '/home/user/.config/rpcs3',
        ],
        [
            'XDG_CONFIG_HOME over HOME',
            { HOME: '/home/user', XDG_CONFIG_HOME: '/home/user/x' },
            '/home/user/x/rpcs3',
        ],
        [
            'at the root when XDG_CONFIG_HOME is set empty, as RPCS3 does',
            { XDG_CONFIG_HOME: '', HOME: '/home/user' },
            '/rpcs3',
        ],
    ])('is %s', (_, env, dir) => {
        expect(rpcs3ConfigDir(env)).toBe(dir);
    });

    it('says a process with neither variable has no settings folder it can find', () => {
        expect(() => rpcs3ConfigDir({ PATH: '/usr/bin' })).toThrow(
            'RPCS3 runs with neither XDG_CONFIG_HOME nor HOME',
        );
    });
});

describe('parseEnviron', () => {
    it("reads /proc/<pid>/environ's NUL-separated variables, an = in a value kept", () => {
        expect(parseEnviron('HOME=/home/user\0OPTS=a=b\0EMPTY=\0junk\0')).toEqual({
            HOME: '/home/user',
            OPTS: 'a=b',
            EMPTY: '',
        });
    });

    it("takes the first of a name given twice, as RPCS3's getenv does", () => {
        expect(
            parseEnviron('XDG_CONFIG_HOME=/a\0HOME=/h\0XDG_CONFIG_HOME=/b\0').XDG_CONFIG_HOME,
        ).toBe('/a');
    });
});

describe('rpcs3Hdd0', () => {
    it.each([
        ['no vfs.yml', null, `${CONFIG}/dev_hdd0`],
        ['a vfs.yml without it', '$(EmulatorDir): ""\n', `${CONFIG}/dev_hdd0`],
        [
            "RPCS3's own, under the emulator folder",
            '$(EmulatorDir): ""\n/dev_hdd0/: $(EmulatorDir)dev_hdd0/\n',
            `${CONFIG}/dev_hdd0`,
        ],
        [
            'an emulator folder set elsewhere',
            '$(EmulatorDir): /home/user/rpcs3data/\n/dev_hdd0/: $(EmulatorDir)dev_hdd0/\n',
            '/home/user/rpcs3data/dev_hdd0',
        ],
        [
            "EmuDeck's, moved",
            '$(EmulatorDir): ""\r\n/dev_hdd0/: /home/user/Emulation/storage/rpcs3/dev_hdd0/\r\n',
            '/home/user/Emulation/storage/rpcs3/dev_hdd0',
        ],
        ['a quoted one', '/dev_hdd0/: "/home/user/hdd0/"\n', '/home/user/hdd0'],
    ])('finds dev_hdd0 with %s', (_, vfs, hdd0) => {
        expect(rpcs3Hdd0(CONFIG, vfs)).toBe(hdd0);
    });
});
