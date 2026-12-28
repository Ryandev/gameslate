/* The shorter name of an exit that opens a map (MAP-561): the place, without "Exit to ". */

const EXIT_TO = /^(exit to\s+)(\S.*)$/i;

/** An exit's name in the two parts its shorter form drops and keeps, or undefined where it has no
 * "Exit to " to drop. */
export function splitExitName(name: string): { to: string; place: string } | undefined {
    const m = EXIT_TO.exec(name);
    return m?.[1] !== undefined && m[2] !== undefined ? { to: m[1], place: m[2] } : undefined;
}
