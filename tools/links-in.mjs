import fs from 'node:fs';
import path from 'node:path';

/**
 * Every link (symbolic link, or a Windows junction) in `folder`, at any depth, and `folder` itself when it is
 * one: their paths, in the order found. A link is never followed, so a loop or a link out of the folder is no
 * harm to the walk. A `folder` that isn't there holds none (PACKSHOW-21).
 */
export function linksIn(folder) {
    const here = lstatOrUndefined(folder);
    if (here === undefined) return [];
    if (here.isSymbolicLink()) return [folder];
    if (!here.isDirectory()) return [];
    const found = [];
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
        const place = path.join(folder, entry.name);
        if (entry.isSymbolicLink()) found.push(place);
        else if (entry.isDirectory()) found.push(...linksIn(place));
    }
    return found;
}

function lstatOrUndefined(place) {
    try {
        return fs.lstatSync(place);
    } catch (err) {
        if (err.code === 'ENOENT') return undefined; /* Recovered: no such place holds no link. */
        throw err;
    }
}

/** What is wrong with the links in `folder`, one line each, naming the flag and the link (PACKSHOW-21). */
export function linkProblems(flag, folder) {
    return linksIn(folder).map(
        link =>
            `${flag}: ${link} is a link: a folder the command copies holds none, as one could lead into the player's own folders`,
    );
}
