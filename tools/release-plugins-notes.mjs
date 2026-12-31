/*
 * The notes half of `yarn release-plugins` (RELPLUG-10): each release's notes are
 * `release-notes/<version>.md` in its own repo, written before the run, held to what changed.
 */
import { parseNotes } from './release-notes.mjs';
import { NEVER_RELEASED } from './release-page.mjs';

/*
 * Git with gh's login, as pin-plugin's `gh` calls use: the global helper here is Windows'
 * credential manager, which waits on a dialog no one sees from an agent's shell. Pull, push and
 * the listed-tags check's ls-remote all go through it.
 */
export const PUSH_AUTH = [
    ...['-c', 'credential.helper='],
    ...['-c', 'credential.helper=!gh auth git-credential'],
];

/** Stops unless the notes are there and fit. The core's own copy of the check, so a repo on an older
 * one is held to today's rules. */
export function checkNotes({ id, dir, version, maps }, { must, coreDir, log }) {
    const changed = maps.filter(m => m.id === id && m.changed);
    let said = '';
    try {
        said = must(
            `${id}: the notes for ${version}`,
            'node',
            [
                ...['tools/release-page.mjs', 'check', version, '--repo', dir],
                ...changed.flatMap(m => ['--maps-changed', m.game]),
            ],
            coreDir,
        );
    } catch (error) {
        const hint = `If an earlier release of ${id} failed and nobody got it, list its tag with why in ${NEVER_RELEASED} there.`;
        throw new Error(`${error instanceof Error ? error.message : String(error)}\n${hint}`, {
            cause: error,
        });
    }
    /* what the check says: the version it counts from, and what the page leaves out (RELPAGE-13) */
    for (const line of said.split('\n').filter(Boolean)) log(`${id}: ${line}`);
}

/** Stops when a tag the repo's never-released list names was deleted on origin: its release run
 * would refuse that after the tag was pushed (RELPAGE-13). */
function checkListedTags({ id, dir }, { must, coreDir }) {
    must(
        `${id}: the tags in ${NEVER_RELEASED}`,
        'node',
        [
            ...['tools/release-page.mjs', 'check-listed-tags', '--repo', dir],
            /* the login the pull and push use: origin may be a private repo */
            ...PUSH_AUTH.filter(a => a !== '-c').flatMap(setting => ['--git-config', setting]),
        ],
        coreDir,
    );
}

/** The release commit's words: the notes' title, and the lessons, which stay off the page. */
export function releaseSubject(version, text) {
    const { title, lessons } = parseNotes(text);
    const subject = `chore(release): ${version}: ${title}`;
    return lessons ? `${subject}\n\nLessons: ${lessons}` : subject;
}

/** Before the first release: its list's tags are on origin, and its notes fit. */
export function checkFirst(repo, deps) {
    checkListedTags(repo, deps);
    checkNotes(repo, deps);
}
