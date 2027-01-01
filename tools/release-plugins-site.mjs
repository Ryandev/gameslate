/*
 * The website half of `yarn release-plugins` (RELPLUG-12): the site lists each plugin's newest release
 * (docs/specs/site.md, SITE-54), so once one is out the look for newer releases is started. GitHub's own timer
 * for it comes hours late.
 */
import { REPO_URL } from './site/shell.mjs';

/** Starts the look (.github/workflows/site-follow.yml) on `main`, which has the website made again. Where it
 * can't, it only says so, with the command to type: the releases are out all the same. */
export function followReleases({ run, log, coreDir }) {
    const repo = new URL(REPO_URL).pathname.slice(1);
    const command = ['workflow', 'run', 'site-follow.yml', '--repo', repo, '--ref', 'main'];
    const asked = run('gh', command, { cwd: coreDir });
    log(
        asked.status === 0
            ? 'the website was asked to look for these releases'
            : `the website wasn't asked to look for these releases (exit ${asked.status}), and by itself it may take hours. By hand: gh ${command.join(' ')}`,
    );
}
