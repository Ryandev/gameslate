/*
 * The commit step of one plugin's release (`release-plugins.mjs`, RELPLUG-13).
 */

/**
 * Commits a release's files through the repo's `check-and-commit`. A first release's files may be
 * committed already (with the scaffold, or by a run that stopped after its commit): nothing is left
 * to commit then, and check-and-commit would fail after its whole check, so the check alone runs.
 */
export function commitRelease({ id, dir, first, paths, message }, must) {
    const status = ['status', '--porcelain', '--', ...paths];
    const nothingToCommit =
        first !== undefined && !must(`${id}: git status`, 'git', status, dir).trim();
    if (nothingToCommit) {
        must(`${id}: yarn run check`, 'yarn', ['run', 'check'], dir);
        return;
    }
    const commit = ['run', 'check-and-commit', '-m', message, ...paths];
    must(`${id}: the release commit`, 'yarn', commit, dir);
}
