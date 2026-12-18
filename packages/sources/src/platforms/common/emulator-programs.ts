/*
 * The names an emulator's own program goes by, so a plugin's `program` pin can never take the
 * emulator itself (#35): a console is read through its platform's view of the game, never as a
 * whole process. Matched against the program's base name, which Wine shows as `xenia_canary.exe`.
 */

/** RetroArch, whichever core a platform reads inside it. */
export const RETROARCH_PROGRAM = /^retroarch(?:\.exe)?$/i;
