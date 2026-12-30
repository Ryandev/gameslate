/*
 * The notes half of `yarn release-plugins` (RELPLUG-10): each release's notes are
 * `release-notes/<version>.md` in its own repo, written before the run, held to what changed.
 */
import { parseNotes } from './release-notes.mjs';

/** Stops unless the notes are there and fit. The core's own copy of the check, so a repo on an older
 * one is held to today's rules. */
export function checkNotes({ id, dir, version, maps }, { must, coreDir }) {
    const changed = maps.filter(m => m.id === id && m.changed);
    must(
        `${id}: the notes for ${version}`,
        'node',
        [
            ...['tools/release-page.mjs', 'check', version, '--repo', dir],
            ...changed.flatMap(m => ['--maps-changed', m.game]),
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
