/* What a command that only asks the permission questions gives its plugin control: it tells no
 * screen and reads no listing (the launch wrapper, `extract-assets`). */
export const QUIET_HOOKS = {
    onLiveSources: () => {},
    onAssetsUpdated: () => {},
    reading: () => ({ records: [], activeGame: null }),
};
