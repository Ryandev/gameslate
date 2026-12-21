#!/usr/bin/env node
/**
 * The mutation score floor (the Workspace3 ratchet, as lint-caps.json is for lint).
 *
 *   node tools/mutation-floor.mjs <scope>            fail if the scope's score is BELOW its floor
 *   node tools/mutation-floor.mjs <scope> --update   raise the floor to the score (never lowers it)
 *
 * <scope> is sdk, daemon or web; the score is read from Stryker's JSON report,
 * `reports/mutation/<scope>/mutation.json` (stryker.config.mjs). Floors live in
 * mutation-score-floor.json and only rise: a lower one needs a hand edit with a reason in the
 * commit message, but the answer to a surviving mutant is a test that kills it.
 * The summary of surviving mutants goes to $GITHUB_STEP_SUMMARY when it is set.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
import { FLOOR_FILE, SCOPES } from './mutation-scopes.mjs';

export { FLOOR_FILE, SCOPES };
const SHOWN = 40;

/** Stryker's own score: killed and timed out, over those and the ones that lived or were never run. */
export function scoreOf(report) {
    const counts = { Killed: 0, Timeout: 0, Survived: 0, NoCoverage: 0 };
    const survivors = [];
    for (const [file, entry] of Object.entries(report.files ?? {})) {
        for (const mutant of entry.mutants ?? []) {
            if (!(mutant.status in counts)) continue;
            counts[mutant.status] += 1;
            if (mutant.status === 'Survived' || mutant.status === 'NoCoverage') {
                survivors.push({
                    file,
                    line: mutant.location?.start?.line ?? 0,
                    mutator: mutant.mutatorName,
                    status: mutant.status,
                    replacement: mutant.replacement ?? null,
                });
            }
        }
    }
    const detected = counts.Killed + counts.Timeout;
    const total = detected + counts.Survived + counts.NoCoverage;
    if (total === 0) throw new Error('the mutation report holds no mutant that counts');
    return {
        score: (detected / total) * 100,
        killed: counts.Killed,
        survived: counts.Survived,
        noCoverage: counts.NoCoverage,
        timeout: counts.Timeout,
        survivors,
    };
}

export function parseFloors(text) {
    const floors = JSON.parse(text);
    for (const [scope, floor] of Object.entries(floors)) {
        if (typeof floor !== 'number' || floor < 0 || floor > 100) {
            throw new Error(`${FLOOR_FILE}: ${scope} must be a number from 0 to 100`);
        }
    }
    return floors;
}

/**
 * The floors with one scope's raised to the score: never lowered; a new scope starts at it. The
 * stored floor is the score cut down to 2 decimals, never rounded up, so it is never above it.
 */
export function raise(floors, scope, score) {
    return { ...floors, [scope]: Math.max(floors[scope] ?? 0, Math.floor(score * 100) / 100) };
}

export function judge(floors, scope, score) {
    const floor = floors[scope];
    if (floor === undefined) {
        return { ok: false, floor: 0, message: `${scope}: no floor in ${FLOOR_FILE}` };
    }
    if (score < floor) {
        return {
            ok: false,
            floor,
            message: `${scope}: mutation score ${score.toFixed(2)}% is below its floor ${floor}%. Kill the surviving mutants with tests; never lower the floor.`,
        };
    }
    return {
        ok: true,
        floor,
        message: `${scope}: mutation score ${score.toFixed(2)}% (floor ${floor}%)`,
    };
}

/** Markdown for the job summary: the score and the first surviving mutants. */
export function summary(scope, result, floor) {
    const lines = [
        `### Mutation score, ${scope}: ${result.score.toFixed(2)}% (floor ${floor}%)`,
        '',
        `Killed ${result.killed}, timed out ${result.timeout}, survived ${result.survived}, no coverage ${result.noCoverage}.`,
        '',
    ];
    if (result.survivors.length === 0) return `${lines.join('\n')}No survivors.\n`;
    lines.push(
        `Surviving mutants (${Math.min(SHOWN, result.survivors.length)} of ${result.survivors.length}); each is a test that can't fail:`,
        '',
        '| File | Line | Mutator | Status | Became |',
        '|---|---|---|---|---|',
    );
    for (const s of result.survivors.slice(0, SHOWN)) {
        const became = (s.replacement ?? '')
            .replace(/\|/g, '\\|')
            .replace(/\s+/g, ' ')
            .slice(0, 60);
        lines.push(`| ${s.file} | ${s.line} | ${s.mutator} | ${s.status} | \`${became}\` |`);
    }
    return `${lines.join('\n')}\n`;
}

function main(argv) {
    const scope = argv.find(a => !a.startsWith('--')) ?? '';
    if (!(scope in SCOPES)) {
        console.error(`usage: mutation-floor.mjs <${Object.keys(SCOPES).join('|')}> [--update]`);
        process.exit(2);
    }
    const reportFile = path.join(ROOT, 'reports/mutation', scope, 'mutation.json');
    const floorFile = path.join(ROOT, FLOOR_FILE);
    const floors = parseFloors(fs.readFileSync(floorFile, 'utf8'));
    const result = scoreOf(JSON.parse(fs.readFileSync(reportFile, 'utf8')));
    const verdict = judge(floors, scope, result.score);
    console.log(verdict.message);
    const md = summary(scope, result, verdict.floor);
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
    else console.log(md);
    if (argv.includes('--update')) {
        const next = raise(floors, scope, result.score);
        fs.writeFileSync(floorFile, `${JSON.stringify(next, null, 2)}\n`);
        console.log(
            `${FLOOR_FILE}: ${scope} ${floors[scope] ?? 'new'} -> ${next[scope]} (raised only).`,
        );
        return;
    }
    if (!verdict.ok) process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main(process.argv.slice(2));
}
