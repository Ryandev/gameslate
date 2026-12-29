/** Whether the app was opened by the Steam entry (STEAMENTRY-02): its address carries `?steam`.
 * Read here only, so whatever else reads it points at this one place. */
export function isSteamEntry(): boolean {
    return new URLSearchParams(window.location.search).has('steam');
}
