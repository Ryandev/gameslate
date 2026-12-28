/*
 * Whether a file pattern a plugin declares is covered by the patterns an agreement recorded
 * (docs/specs/game-folder.md, GAMEDIR-51).
 */

/* a pattern as a regular expression: `*` is any run of characters inside one name, never a `/`; the
 * rest is literal (the characters a pattern may hold are letters, digits, `_.-*`, /) */
function bodyOf(pattern: string): string {
    return pattern
        .split('*')
        .map(part => part.replace(/[.\-/\\^$+?()[\]{}|]/g, '\\$&'))
        .join('[^/]*');
}

/* the folder part is compared exactly (on Linux `Mods/` and `mods/` are two folders), the file name
 * in any case (GAMEDIR-51) */
function covers(recorded: string, pattern: string): boolean {
    const at = (text: string): number => text.lastIndexOf('/') + 1;
    const [recordedDir, recordedName] = [
        recorded.slice(0, at(recorded)),
        recorded.slice(at(recorded)),
    ];
    const [dir, name] = [pattern.slice(0, at(pattern)), pattern.slice(at(pattern))];
    return (
        new RegExp(`^${bodyOf(recordedDir)}$`).test(dir) &&
        new RegExp(`^${bodyOf(recordedName)}$`, 'i').test(name)
    );
}

/** Whether every file `pattern` can match is one a recorded pattern matches: the pattern read as a
 * name, its own `*` standing for itself, which only a recorded `*` can match, so no file outside
 * the recorded patterns is covered. */
export const coveredBy = (pattern: string, recorded: readonly string[]): boolean =>
    recorded.some(r => covers(r, pattern));
