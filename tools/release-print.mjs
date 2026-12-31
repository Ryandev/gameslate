#!/usr/bin/env node
/*
 * The page of a core release already out, read at its tag, for putting on GitHub by hand (RELPAGE-16,
 * `docs/specs/release-page.md`). It changes nothing itself:
 *
 *   node tools/release-print.mjs <version> [--repo <dir>] > <new file>
 */
import path from 'node:path';
import { parseArgs } from 'node:util';
import { parseNotes } from './release-notes.mjs';
import {
    DOWNLOAD_PICTURE,
    NEVER_RELEASED,
    fileAt,
    git,
    holds,
    neverReleased,
    notesFile,
    readRelease,
    releasePage,
    requirePicture,
} from './release-page.mjs';
import { REPO_URL } from './site/shell.mjs';

/* not the clone's origin, as in the release's own run: one made before the rename still has the old name */
const SLUG = new URL(REPO_URL).pathname.slice(1);

/* A release from before the picture links it at the commit that brought it in, which no more changes
 * than a tag does. */
function pictureAt(repo, tag) {
    if (holds(repo, tag, DOWNLOAD_PICTURE)) return tag;
    requirePicture(repo, { installs: true });
    return git(
        repo,
        ...['log', '-1', '--diff-filter=A', '--format=%H', 'HEAD', '--', DOWNLOAD_PICTURE],
    ).trim();
}

function printed(repo, version) {
    const tag = `v${version}`;
    if (!/^\d+\.\d+\.\d+$/.test(version) || !git(repo, 'tag', '--list', tag).trim())
        throw new Error(`"${version}" is no release here: there is no tag ${tag}`);
    if (neverReleased(repo, 'HEAD').includes(tag))
        throw new Error(`${tag} was never released: ${NEVER_RELEASED} names it`);
    const text = fileAt(repo, tag, notesFile(version));
    if (text === undefined) throw new Error(`${tag} has no ${notesFile(version)}`);
    const release = readRelease({ repo, version, at: tag });
    return releasePage(parseNotes(text), release, SLUG, pictureAt(repo, tag)).body;
}

try {
    const { values, positionals } = parseArgs({
        allowPositionals: true,
        options: { repo: { type: 'string' } },
    });
    if (positionals.length !== 1)
        throw new Error('usage: release-print.mjs <version> [--repo <dir>]');
    const repo = path.resolve(values.repo ?? path.join(import.meta.dirname, '..'));
    process.stdout.write(printed(repo, positionals[0]));
} catch (e) {
    /* Reported: the reason, and an exit a caller stops on. */
    console.error(`release-print: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
}
