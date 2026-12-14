/* Every console's own modules, for the daemon's tests and drive's commands. A console's tooling
 * takes its own entry (`@gameslate/sources/consoles/<id>`), never this one; the daemon reaches a
 * console only through the Platform interface and PLATFORMS (`@gameslate/sources`); ESLint
 * enforces both (docs/platforms.md). */
export * from './consoles/n64.js';
export * from './consoles/psx.js';
export * from './consoles/ps3.js';
export * from './consoles/xbox360.js';
