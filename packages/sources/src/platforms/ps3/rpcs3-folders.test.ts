import { describe, expect, it } from 'vitest';
import { rpcs3ConfigDir, rpcs3Hdd0 } from './rpcs3-folders.js';

const CONFIG = '/home/user/.config/rpcs3';

describe('rpcs3ConfigDir', () => {
    it('is under XDG_CONFIG_HOME when it is set', () => {
        expect(rpcs3ConfigDir({ XDG_CONFIG_HOME: '/home/user/conf' })).toBe(
            '/home/user/conf/rpcs3',
        );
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
