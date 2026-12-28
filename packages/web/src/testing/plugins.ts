import type { InstalledInfo, KnownPlugin, PluginsResponse, PluginView } from '@gameslate/sdk';
import { vi } from 'vitest';
import type { PluginsApi } from '../hooks/usePlugins.js';

/* What the Plugins pages' tests share: a plugin as the PC lists it, one that isn't installed, and
 * an api over them whose every action is a spy. */

export const SHA = 'a'.repeat(64);

export const installedInfo = (over: Partial<InstalledInfo> = {}): InstalledInfo => ({
    url: 'https://example.test/idtech1/manifest.json',
    updates: true,
    autoUpdate: false,
    previous: null,
    update: null,
    checkError: null,
    index: null,
    ...over,
});

export const pluginView = (over: Partial<PluginView> = {}): PluginView => ({
    id: 'idtech1',
    name: 'idTech 1',
    version: '0.1.0',
    untested: false,
    updateNotices: [],
    installed: installedInfo(),
    notices: false,
    author: 'Ada Example',
    credits: [],
    features: { live: { available: true, on: true }, assets: { available: true, on: true } },
    mayRead: ['Read Doom while it runs'],
    files: { lines: [], grants: [], accepted: true, problem: null },
    games: [
        {
            id: 'game-a',
            title: 'Doom',
            sources: [{ label: 'Steam DOOM', folder: '~/Steam/rerelease', blocked: false }],
            unoffered: [],
            blocked: false,
            maps: { state: 'none' },
        },
    ],
    ...over,
});

export const knownPlugin = (over: Partial<KnownPlugin> = {}): KnownPlugin => ({
    id: 'sonic',
    name: 'Sonic',
    version: '0.3.0',
    games: [{ id: 'sonic1', title: 'Sonic the Hedgehog' }],
    permissions: [{ key: 'read-sonic', label: 'Read Sonic while it runs' }],
    files: [],
    sha256: SHA,
    blocked: null,
    ...over,
});

export const pluginsData = (over: Partial<PluginsResponse> = {}): PluginsResponse => ({
    plugins: [pluginView()],
    job: null,
    hidden: [],
    known: [],
    refused: [],
    installError: null,
    switchesProblem: null,
    foldersError: null,
    blocks: { problem: null, games: [], folders: [] },
    reading: [],
    ...over,
});

export function pluginsApi(
    data: Partial<PluginsResponse> = {},
    over: Partial<PluginsApi> = {},
): PluginsApi {
    return {
        data: pluginsData(data),
        error: null,
        setFeature: vi.fn(async () => {}),
        startJob: vi.fn(async () => {}),
        cancelJob: vi.fn(async () => {}),
        blockGame: vi.fn(async () => {}),
        isSaving: () => false,
        blockFolder: vi.fn(async () => {}),
        preview: vi.fn(() => Promise.reject(new Error('not looked up'))),
        install: vi.fn(() => Promise.resolve()),
        update: vi.fn(async () => {}),
        installKnown: vi.fn(async () => {}),
        rollback: vi.fn(async () => {}),
        remove: vi.fn(async () => {}),
        setHidden: vi.fn(async () => {}),
        setAutoUpdate: vi.fn(async () => {}),
        acceptFiles: vi.fn(async () => {}),
        answerFolder: vi.fn(async () => {}),
        listPlugins: vi.fn(() => Promise.resolve(pluginsData(data))),
        enableMaps: vi.fn(async () => {}),
        buildAnswer: vi.fn(async () => {}),
        ...over,
    };
}
