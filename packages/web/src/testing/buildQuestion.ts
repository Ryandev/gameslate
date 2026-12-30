import type { PluginsResponse, PluginView } from '@mabelguide/sdk';

/* A plugin that builds maps for one game with none built, as the PC lists it (FIRSTRUN-10). */

export const questionGame = (
    over: Partial<PluginView['games'][number]> = {},
): PluginView['games'][number] => ({
    id: 'oot',
    title: 'Ocarina of Time',
    sources: [{ label: 'The ROM', folder: '~/Games/oot', blocked: false }],
    unoffered: [],
    blocked: false,
    maps: { state: 'none' },
    /* the PC's answer: a folder that holds the files, not said no to, nothing ended */
    build: { folder: '~/Games/oot', missing: false, declined: false, ended: null },
    ...over,
});

export const questionPlugin = (over: Partial<PluginView> = {}): PluginView => ({
    id: 'soh',
    name: 'Ship of Harkinian',
    version: '1.0.0',
    untested: false,
    updateNotices: [],
    installed: null,
    notices: false,
    author: null,
    credits: [],
    features: { live: { available: true, on: true }, assets: { available: true, on: true } },
    mayRead: [],
    files: {
        lines: [{ folder: '~/Games/oot', files: 'the .o2r file' }],
        grants: [{ folder: '~/Games/oot', pattern: '*.o2r' }],
        accepted: false,
        problem: null,
    },
    games: [questionGame()],
    ...over,
});

export const questionData = (
    p: PluginView = questionPlugin(),
    over: Partial<PluginsResponse> = {},
): PluginsResponse => ({
    plugins: [p],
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
