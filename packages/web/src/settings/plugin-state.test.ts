import type { InstalledInfo, PluginView } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { authorLine, stateOf } from './plugin-state.js';

const info = (over: Partial<InstalledInfo> = {}): InstalledInfo => ({
    url: 'https://example.test/m.json',
    updates: true,
    autoUpdate: false,
    update: null,
    checkError: null,
    index: null,
    ...over,
});
const view = (over: Partial<PluginView> = {}): PluginView => ({
    id: 'p',
    name: 'P',
    version: '1.0.0',
    untested: false,
    updateNotices: [],
    installed: info(),
    notices: false,
    author: null,
    credits: [],
    features: { live: { available: true, on: true }, assets: { available: false, on: false } },
    mayRead: [],
    files: { lines: [], grants: [], accepted: true, problem: null },
    games: [],
    ...over,
});
const sha = 'a'.repeat(64);
const permission = { key: 'read-x', label: 'Read x' };
const update = (over = {}) => ({
    version: '1.1.0',
    sha256: sha,
    wants: [],
    automatic: false,
    shown: 'c'.repeat(64),
    waitingForGame: false,
    ...over,
});
const pin = (over = {}) => ({ version: '2.0.0', sha256: sha, wants: [], blocked: null, ...over });

describe('SETTINGS-312: a plugin states its state in a word, after a mark', () => {
    const cases: [string, PluginView, string, boolean][] = [
        [
            'an update that wants more waits on the player',
            view({ installed: info({ update: update({ wants: [permission] }) }) }),
            'Update wants a new permission',
            true,
        ],
        [
            "the core's newer pin that wants more waits on the player",
            view({ installed: info({ index: pin({ wants: [permission] }) }) }),
            'Update wants a new permission',
            true,
        ],
        [
            'an update is ready',
            view({ installed: info({ update: update() }) }),
            'Update ready',
            false,
        ],
        ['a pin that is ready', view({ installed: info({ index: pin() }) }), 'Update ready', false],
        [
            'a pin that cannot be installed yet is not ready, and never waits on the player',
            view({
                installed: info({ index: pin({ wants: [permission], blocked: 'needs sdk' }) }),
            }),
            'Up to date',
            false,
        ],
        [
            'needs an update',
            view({ updateNotices: ['read by header only'] }),
            'Needs an update',
            false,
        ],
        ['untested', view({ untested: true }), 'Not tested with this version', false],
        [
            'SETTINGS-907: a failed check',
            view({ installed: info({ checkError: 'offline' }) }),
            'Not checked',
            false,
        ],
        ['a preset', view({ installed: null }), 'Built in', false],
        [
            'a plain zip never says up to date',
            view({ installed: info({ updates: false }) }),
            'No updates: added from a zip',
            false,
        ],
        ['nothing to say', view(), 'Up to date', false],
    ];
    it.each(cases)('%s', (_name, plugin, word, waiting) => {
        expect(stateOf(plugin)).toEqual({ word, waiting });
    });
});

describe('SETTINGS-310: an author, or "Author not given"', () => {
    it('says the author, else says none was given', () => {
        expect(authorLine(view({ author: 'Ada' }))).toBe('Ada');
        expect(authorLine(view({ author: null }))).toBe('Author not given');
    });
});
