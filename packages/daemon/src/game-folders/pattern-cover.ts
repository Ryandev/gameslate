/*
 * Whether a file pattern a plugin declares is covered by the patterns an agreement recorded
 * (docs/specs/game-folder.md, GAMEDIR-51).
 */

/* a recorded pattern as a matcher: `*` is any run of characters inside one name, never a `/`; the
 * rest is literal, in any case (the characters a pattern may hold are letters, digits, `_.-*`, /) */
function matcherOf(recorded: string): RegExp {
    const body = recorded
        .split('*')
        .map(part => part.replace(/[.\-/\\^$+?()[\]{}|]/g, '\\$&'))
        .join('[^/]*');
    return new RegExp(`^${body}$`, 'i');
}

/** Whether every file `pattern` can match is one a recorded pattern matches: the pattern read as a
 * name, its own `*` standing for itself, which only a recorded `*` can match, so no file outside
 * the recorded patterns is covered. */
export const coveredBy = (pattern: string, recorded: readonly string[]): boolean =>
    recorded.some(r => matcherOf(r).test(pattern));
