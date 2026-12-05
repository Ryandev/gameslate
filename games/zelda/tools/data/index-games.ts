/* Ported verbatim from the retired tools/build-zelda-registry.py (git history); the registry output must stay byte-identical. */

/* The index.json entries this builder owns; other games' entries are kept as they are. */
export const INDEX_GAMES = {
    'perfect-dark': {
        title: 'Perfect Dark',
        subtitle: 'N64 Decompilation PC Port',
        manifest: 'games/perfect-dark/manifest.json',
        hints: 'games/perfect-dark/hints.json',
        nativeBuilds: [
            {
                buildId: '0925a5f6e0de10051c35266dac91f2e6771078bd',
                region: 'pal-final',
                platform: 'linux-x86_64',
                executableHint: 'pd.pal.x86_64',
            },
            {
                buildId: '78eeb068a6707049c30a08e925e643cc3cab9e6c',
                region: 'ntsc-final',
                platform: 'linux-x86_64',
                executableHint: 'pd.x86_64',
            },
        ],
        romIds: ['NPDE', 'NPDP', 'NPDJ'],
    },
    'ship-of-harkinian': {
        title: 'The Legend of Zelda: Ocarina of Time',
        subtitle: 'Ship of Harkinian PC Port (9.1.2)',
        manifest: 'games/ship-of-harkinian/manifest.json',
        hints: 'games/ship-of-harkinian/hints.json',
        nativeBuilds: [
            {
                buildId: '0cd3fd52dd8834afa2fee593e555cb3ea893fab2',
                region: 'soh-9.1.2-linux-x64',
                platform: 'linux-x86_64',
                executableHint: 'soh.elf',
            },
        ],
        romIds: ['CZLE', 'CZLP', 'NZLE', 'NZLP'],
    },
    '2ship2harkinian': {
        title: "The Legend of Zelda: Majora's Mask",
        subtitle: '2 Ship 2 Harkinian PC Port (4.0.2)',
        manifest: 'games/2ship2harkinian/manifest.json',
        hints: 'games/2ship2harkinian/hints.json',
        nativeBuilds: [
            {
                buildId: '6d7eb1038a1eab8e024a0fa78c02b9ac4ccdff86',
                region: '2s2h-4.0.2-linux-x64',
                platform: 'linux-x86_64',
                executableHint: '2s2h.elf',
            },
        ],
        romIds: ['NZSE', 'NZSP', 'NZSJ'],
    },
};

export const CHANNEL_TAG = 'registry-2026.11.26-pd-zelda-complete';
export const CHANNEL_UPDATED_AT = '2026-11-26T12:52:00Z';
