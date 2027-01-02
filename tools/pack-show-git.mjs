import path from 'node:path';

/*
 * Where a sheet may be written, as git sees it (PACKSHOW-24): the sheets are made from the player's game files,
 * so one inside a repo's work tree that git does not ignore would be committed with a `git add .`.
 * `run(args, cwd)` is git's answer, `{ status, stdout }` (`status` null when git did not start), and
 * `exists(folder)` says whether a folder is there; both are injected, so the part is tested without a repo.
 */

/* the nearest folder of `dir`'s own or above it that is there: git can't be run in a folder not made yet */
function nearestFolder(dir, exists) {
    let at = dir;
    while (!exists(at)) {
        const parent = path.dirname(at);
        if (parent === at) return at;
        at = parent;
    }
    return at;
}

/** Why `files` (the sheets' paths) can't be written, or undefined: they lie in a git work tree (or in its own
 * folder) and one of them is not ignored. With no git, or outside any work tree, there is nothing to say. */
export function outGitProblem({ out, files, run, exists }) {
    const cwd = nearestFolder(out, exists);
    const asked = run(['rev-parse', '--is-inside-work-tree', '--is-inside-git-dir'], cwd);
    if (asked.status !== 0) return undefined;
    const [inWorkTree, inGitDir] = asked.stdout.trim().split('\n');
    if (inGitDir === 'true')
        return `${out} is inside a git folder: the sheets come from the player's game files`;
    if (inWorkTree !== 'true') return undefined;
    for (const file of files) {
        const ignored = run(['check-ignore', '-q', '--', file], cwd);
        if (ignored.status !== 0)
            return `${out} is inside a git work tree, and git does not ignore ${file}: the sheets come from the player's game files, so add the folder to .gitignore or choose one outside the repo`;
    }
    return undefined;
}
