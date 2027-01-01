/*
 * The website half of `yarn release-plugins` (RELPLUG-12): it lists each plugin's newest release
 * (docs/specs/site.md, SITE-54), so once one is out it is made again.
 */
import { REPO_URL } from './site/shell.mjs';

/** Starts the website's workflow on `main`. It only says so when it can't: the site looks by itself every
 * hour (.github/workflows/site-follow.yml). */
export function remakeSite({ run, log, coreDir }) {
    const slug = new URL(REPO_URL).pathname.slice(1);
    const asked = run('gh', ['workflow', 'run', 'pages.yml', '--repo', slug, '--ref', 'main'], {
        cwd: coreDir,
    });
    log(
        asked.status === 0
            ? 'the website is being made again with these releases'
            : `the website wasn't started (exit ${asked.status}): it looks for new releases by itself within the hour`,
    );
}
