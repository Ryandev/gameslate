import { describe, expect, it } from 'vitest';
import { hiddenPresets } from './install-files.js';

describe('hiddenPresets', () => {
    const isHidden = hiddenPresets('/home/user/.local/share/gameslate/installed', new Set(['n64']));
    it.each([
        ['a hidden preset', 'n64', '/opt/gameslate/plugins/n64', true],
        ['a preset not hidden', 'idtech1', '/opt/gameslate/plugins/idtech1', false],
        [
            'an install with a hidden id',
            'n64',
            '/home/user/.local/share/gameslate/installed/plugins/n64',
            false,
        ],
        [
            'the same, by a path with a trailing slash',
            'n64',
            '/home/user/.local/share/gameslate/installed/plugins/n64/',
            false,
        ],
        [
            'an install, by a path that is not normalised',
            'n64',
            '/home/user/.local/share/gameslate/installed/x/../plugins/n64',
            false,
        ],
        [
            'a preset deeper under the install folder',
            'n64',
            '/home/user/.local/share/gameslate/installed/plugins/x/n64',
            true,
        ],
    ])('%s: %s', (_what, id, dir, want) => {
        expect(isHidden({ manifest: { id }, dir })).toBe(want);
    });
});
