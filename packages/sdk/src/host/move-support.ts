import fs from 'node:fs';
import path from 'node:path';
import { parseGameSupportReadme } from '../game-support/game-support.js';
import { fileFromSupport, formatSupportJson } from '../game-support/support-file.js';
import { insertGameSupportBlock, splitSupportFrontmatter } from '../game-support/support-render.js';

/*
 * `gameslate-plugin move-support <gamesDir>`: a plugin repo's move from the YAML at the top of each
 * game's README to its `support.json` (docs/specs/game-support.md, SUPPORT-09). Safe to run twice,
 * and never overwrites a `support.json` that exists.
 */

export interface MoveSupportResult {
    /** games whose YAML became a support.json */
    moved: string[];
    /** games that already had a support.json: it and their README are left as they are */
    kept: string[];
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

/** Moves every game under `gamesDir` whose README still has its support YAML. */
export function moveSupportToFiles(opts: { gamesDir: string }): MoveSupportResult {
    const result: MoveSupportResult = { moved: [], kept: [], problems: [] };
    for (const { name, dir } of gameReadmes(opts.gamesDir)) {
        const readmePath = path.join(dir, 'README.md');
        const recordPath = path.join(dir, 'support.json');
        const { yaml, body } = splitSupportFrontmatter(fs.readFileSync(readmePath, 'utf8'));
        if (yaml === undefined) continue;
        if (fs.existsSync(recordPath)) {
            result.kept.push(name);
            continue;
        }
        try {
            const { support } = parseGameSupportReadme(fs.readFileSync(readmePath, 'utf8'));
            const file = fileFromSupport(support);
            fs.writeFileSync(recordPath, formatSupportJson(file));
            fs.writeFileSync(readmePath, insertGameSupportBlock(body, file));
            result.moved.push(support.gameId);
        } catch (e) {
            /* Reported: named in `problems`, which the command prints and exits 1 on. */
            const rel = path.relative(opts.gamesDir, readmePath).split(path.sep).join('/');
            result.problems.push(`${rel}: ${e instanceof Error ? e.message : String(e)}`);
        }
    }
    return result;
}
