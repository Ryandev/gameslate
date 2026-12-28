/** SETTINGS-82: the camera button on Settings → Plugins' list. */
export function checkQrButton(
    page: unknown,
    game: string,
    expect: (game: string, ok: boolean, message: string) => void,
): Promise<void>;
