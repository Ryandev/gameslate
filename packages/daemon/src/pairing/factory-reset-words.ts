/*
 * The Factory reset's words (docs/specs/pairing.md, PAIRING-18, 62; windows-tray.md, TRAY-13): the
 * tray's message box, the command's question and the Steam shortcut's page ask the same
 * sentence, the maintainer's own text (2026-12-22, #194). The app's Danger zone asks it too, in
 * two parts (packages/web, DangerZone), a package that can't import this one.
 */
export const FACTORY_RESET_NAME = 'Factory reset';

export const FACTORY_RESET_QUESTION =
    'Factory reset GameSlate? Every device is removed, including the primary one. The next device to open GameSlate becomes the primary device.';

/** What is said once the reset is written. */
export const FACTORY_RESET_DONE =
    'GameSlate was reset. Every device is removed, including the primary one. The next device to open GameSlate becomes the primary device.';
