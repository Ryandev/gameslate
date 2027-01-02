#!/usr/bin/env node
/*
 * Holds the notes of a plugin's coming release to what changed since the last one, in every check, so a
 * change made after they were written is told or left out while it is fresh (RELPAGE-26,
 * `docs/specs/release-page.md` (in the core repo)). `release-page.mjs check` asks it again before the tag,
 * with the record of the disc tests.
 *
 *   node tools/release-fit.mjs [--repo <dir>] [--at <commit or tree>]    (the working tree)
 *
 * The same file is the core's `tools/release-fit.mjs` and the plugin template's; the template test
 * fails when they differ. Node built-ins only.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
    checkedRelease,
    fileAt,
    git,
    holds,
    MANIFEST,
    notesFile,
    previousTag,
} from './release-page.mjs';

/* the tree the working tree would commit: what is tracked, or new and not ignored */
function workingTree(repo) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-notes-fit-'));
    const env = { ...process.env, GIT_INDEX_FILE: path.join(dir, 'index') };
    const inIndex = (...args) =>
        execFileSync('git', ['-C', repo, ...args], {
            encoding: 'utf8',
            env,
            stdio: ['ignore', 'pipe', 'pipe'],
        });
    try {
        inIndex('read-tree', 'HEAD');
        inIndex('add', '-A');
        return inIndex('write-tree').trim();
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

/* the log and the tags are read from a commit, so the tree gets one on HEAD that no branch holds */
const NOBODY = ['-c', 'user.name=notes-fit', '-c', 'user.email=notes-fit@localhost'];
const onHead = (repo, tree) =>
    git(repo, ...NOBODY, 'commit-tree', tree, '-p', 'HEAD', '-m', 'the tree being checked').trim();

/**
 * The line to say of the notes of the version a plugin's repo is at, in `at` or the working tree: that they
 * fit, or why there is nothing to compare; undefined where there is no plugin. Throws when they don't fit.
 */
export function notesFit(folder, at) {
    const repo = git(folder, 'rev-parse', '--show-toplevel').trim();
    const tree = at ? git(repo, 'rev-parse', `${at}^{tree}`).trim() : workingTree(repo);
    if (!holds(repo, tree, MANIFEST)) return undefined;
    const { version } = JSON.parse(fileAt(repo, tree, 'package.json'));
    const text = fileAt(repo, tree, notesFile(version));
    if (text === undefined) return `no notes for ${version} yet, so none to compare`;
    /* the gaming PC is sent commits and no tag; there the sender has compared them already */
    if (!git(repo, 'tag', '--list', 'v*').trim())
        return `the notes for ${version} aren't compared here: this copy has no release's tag`;
    if (git(repo, 'tag', '--list', `v${version}`).trim())
        return `${version} is tagged, so its notes stay as they are`;
    const commit = onHead(repo, tree);
    const previous = previousTag(repo, version, commit);
    /* a first release, or a clone cut short of the last one: everything would read as changed */
    if (previous === undefined)
        return `the notes for ${version} aren't compared here: no earlier release is in this history`;
    checkedRelease({ repo, version, at: commit, text });
    return `the notes for ${version} fit what changed since ${previous}`;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
    try {
        const value = { type: 'string' };
        const { repo, at } = parseArgs({ options: { repo: value, at: value } }).values;
        const line = notesFit(
            repo ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..'),
            at,
        );
        if (line !== undefined) console.log(line);
    } catch (e) {
        /* Reported: every reason the notes don't fit, and an exit the check stops on */
        console.error(`release-fit: ${e instanceof Error ? e.message : String(e)}`);
        process.exit(1);
    }
}
