import fs from 'node:fs';
import path from 'node:path';
import { guard } from '../guard.js';
import { parseGameSupportReadme } from '../game-support/game-support-schema.js';
import { formatSupportJson, unfilledNotes } from '../game-support/support-file.js';
import { fileFromSupport } from '../game-support/support-file-schema.js';
import { insertGameSupportBlock, splitSupportFrontmatter } from '../game-support/support-render.js';

/*
 * `mabel-plugin move-support <gamesDir>`: a plugin repo's move from the YAML at the top of each
 * game's README to its `support.json` (docs/specs/game-support.md, SUPPORT-09). Safe to run twice,
 * and never overwrites a `support.json` that exists.
 */

export interface MoveSupportResult {
    /** games whose YAML became a support.json */
    moved: string[];
    /** games that already had a support.json: it and their README are left as they are */
    kept: string[];
    /** games whose README has no YAML at the top: nothing to move, said so rather than passed over */
    skipped: string[];
    /** `<game>: <id>` of each partial written with an empty note, for a person to fill in */
    toFill: string[];
    problems: string[];
}

/* each folder of gamesDir with a README, or gamesDir itself for a one-game plugin */
function gameReadmes(gamesDir: string): Array<{ name: string; dir: string }> {
    const games = fs
        .readdirSync(gamesDir, { withFileTypes: true })
        .filter(d => d.isDirectory() && fs.existsSync(path.join(gamesDir, d.name, 'README.md')))
        .map(d => ({ name: d.name, dir: path.join(gamesDir, d.name) }))
        .sort((a, b) => a.name.localeCompare(b.name));
    if (games.length > 0 || !fs.existsSync(path.join(gamesDir, 'README.md'))) return games;
    return [{ name: path.basename(gamesDir), dir: gamesDir }];
}

/* The record is written first, with 'wx' so a file that appeared since is never overwritten (and
 * two runs never race); the README follows, and if that fails the record is taken away again, so a
 * failure between the two leaves the repo as it was. */
function writeBoth(p: { recordPath: string; readmePath: string; record: string; readme: string }) {
    fs.writeFileSync(p.recordPath, p.record, { flag: 'wx' });
    try {
        fs.writeFileSync(p.readmePath, p.readme);
    } catch (e) {
        fs.rmSync(p.recordPath, { force: true });
        throw e;
    }
}

/** Moves every game under `gamesDir` whose README still has its support YAML. */
export function moveSupportToFiles(opts: { gamesDir: string }): MoveSupportResult {
    const result: MoveSupportResult = {
        moved: [],
        kept: [],
        skipped: [],
        toFill: [],
        problems: [],
    };
    for (const { name, dir } of gameReadmes(opts.gamesDir)) {
        const readmePath = path.join(dir, 'README.md');
        const recordPath = path.join(dir, 'support.json');
        const { yaml, body } = splitSupportFrontmatter(fs.readFileSync(readmePath, 'utf8'));
        const hasRecord = fs.existsSync(recordPath);
        if (yaml === undefined) {
            /* moved before, with its record beside it: nothing to say; else nothing to move */
            if (!hasRecord) result.skipped.push(name);
            continue;
        }
        if (hasRecord) {
            result.kept.push(name);
            continue;
        }
        try {
            const { support } = parseGameSupportReadme(fs.readFileSync(readmePath, 'utf8'));
            /* a game's folder is its id (a one-game plugin's folder is the plugin's own) */
            guard(
                dir === opts.gamesDir || support.gameId === name,
                `frontmatter gameId "${support.gameId}" != folder "${name}"`,
            );
            const file = fileFromSupport(support);
            writeBoth({
                recordPath,
                readmePath,
                record: formatSupportJson(file),
                readme: insertGameSupportBlock(body, file),
            });
            result.moved.push(support.gameId);
            result.toFill.push(...unfilledNotes(file).map(id => `${support.gameId}: ${id}`));
        } catch (e) {
            /* Reported: named in `problems`, which the command prints and exits 1 on. */
            const rel = path.relative(opts.gamesDir, readmePath).split(path.sep).join('/');
            result.problems.push(`${rel}: ${e instanceof Error ? e.message : String(e)}`);
        }
    }
    return result;
}
