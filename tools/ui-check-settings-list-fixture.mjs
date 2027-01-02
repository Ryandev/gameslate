/* The props the Settings list check mounts SettingsPage with (tools/ui-check-settings-list.mjs, and
 * packages/web/src/panels/SettingsListFixture.test.tsx, which holds that they render the page). */

const noop = () => undefined;
const everything = base => new Proxy(base, { get: (t, k) => (k in t ? t[k] : noop) });
const plugin = (id, name, update) => ({
    id,
    name,
    version: '1.0.0',
    untested: false,
    updateNotices: [],
    notices: false,
    author: null,
    games: [],
    installed: {
        url: 'https://example.test/' + id,
        updates: true,
        autoUpdate: false,
        previous: null,
        update,
        checkError: null,
        index: null,
    },
});
const waiting = {
    version: '1.1.0',
    sha256: 'a'.repeat(64),
    wants: ['read'],
    automatic: false,
    shown: 'c'.repeat(64),
    waitingForGame: false,
};
const make = over => ({
    titleStrip: null,
    connStatus: 'live',
    isGameRunning: true,
    gameId: 'oot',
    gameTitle: 'Ocarina of Time',
    connectedClients: 2,
    stayAwakeOn: true,
    onToggleStayAwake: noop,
    llmSettings: { kind: 'anthropic', apiKey: '', baseUrl: '', model: '', tokensPerDay: 0 },
    onChangeLlmSettings: noop,
    aiUsage: { day: '', tokens: 0 },
    chatOptions: { hintTier: 1, drawMapTrails: false },
    onChangeChatOptions: noop,
    plugins: everything({
        data: {
            plugins: [plugin('a', 'Example Quest', waiting), plugin('b', 'Other', null)],
            known: [],
            reading: [],
        },
        error: null,
    }),
    pairing: everything({
        view: { asker: 'pc', hasMain: true, devices: [], pending: [] },
        error: null,
        code: null,
    }),
    spoilers: {
        gameTitle: 'Ocarina of Time',
        level: 'left',
        revealed: 0,
        onLevel: noop,
        onHideRevealed: noop,
    },
    ...over,
});

/** The page's props: one plugin with an update waiting, or (quiet) nothing waiting. */
export const listProps = quiet =>
    quiet
        ? make({
              plugins: everything({
                  data: { plugins: [plugin('b', 'Other', null)], known: [], reading: [] },
                  error: null,
              }),
          })
        : make({});
