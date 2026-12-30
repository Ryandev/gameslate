#!/usr/bin/env node
/**
 * The mutation score floor (the Workspace3 ratchet, as lint-caps.json is for lint).
 *
 *   node tools/mutation-floor.mjs <scope|all>            fail if a scope's score is BELOW its floor
 *   node tools/mutation-floor.mjs <scope|all> --update   raise the floor to the score (never lowers it)
 *
 * <scope> is sdk, daemon or web; the score is the whole scope's, read from every one of its
 * parts' Stryker reports, `reports/mutation/<scope>-<part>/mutation.json` (stryker.config.mjs;
 * `gh run download <run> -D reports/mutation` puts a night's there). Floors live in
 * mutation-score-floor.json and only rise: a lower one needs a hand edit with a reason in the
 * commit message, but the answer to a surviving mutant is a test that kills it.
 * The summary of surviving mutants goes to $GITHUB_STEP_SUMMARY when it is set.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
import { FLOOR_FILE, PARTS, SCOPES, partName } from './mutation-scopes.mjs';

export { FLOOR_FILE, SCOPES };
const SHOWN = 40;

/* The statuses the score counts (MUTATION-05). */
const COUNTED = ['Killed', 'Timeout', 'Survived', 'NoCoverage'];

const statusesOf = report =>
    Object.values(report.files ?? {}).flatMap(entry => (entry.mutants ?? []).map(m => m.status));

/**
 * One scope's report from its parts' (one per entry, `undefined` where a part left none). A part
 * missing, or with no mutant that counts, is no score at all: the rest would be judged as if it
 * were the whole. Nor is a scope whose tests noticed no mutant: they ran on nothing.
 */
export function wholeReport(scope, reports) {
    const missing = reports.flatMap((report, i) => (report ? [] : [i + 1]));
    if (missing.length > 0) {
        throw new Error(
            `${scope}: no report from part ${missing.join(', ')} of ${reports.length}, so no score`,
        );
    }
    const counted = reports.map(report => statusesOf(report).filter(s => COUNTED.includes(s)));
    const empty = counted.flatMap((statuses, i) => (statuses.length === 0 ? [i + 1] : []));
    if (empty.length > 0) {
        throw new Error(
            `${scope}: no mutant that counts in part ${empty.join(', ')} of ${reports.length}, so no score`,
        );
    }
    if (!counted.flat().some(s => s === 'Killed' || s === 'Timeout')) {
        throw new Error(`${scope}: no mutant was killed or timed out, so its tests tested nothing`);
    }
    const files = {};
    for (const report of reports) {
        for (const [file, entry] of Object.entries(report.files ?? {})) {
            if (file in files) throw new Error(`${scope}: two parts both report ${file}`);
            files[file] = entry;
        }
    }
    return { files };
}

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
    const left = statusesOf(report);
    return {
        score: (detected / total) * 100,
        killed: counts.Killed,
        survived: counts.Survived,
        noCoverage: counts.NoCoverage,
        timeout: counts.Timeout,
        ignored: left.filter(s => s === 'Ignored').length,
        errored: left.filter(s => s === 'RuntimeError' || s === 'CompileError').length,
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
        `Killed ${result.killed}, timed out ${result.timeout}, survived ${result.survived}, no coverage ${result.noCoverage}. Left out: ${result.ignored} static, ${result.errored} errored.`,
        '',
    ];
    if (result.survivors.length === 0) return `${lines.join('\n')}No survivors.\n\n`;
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
    return `${lines.join('\n')}\n\n`;
}

function readPart(scope, part) {
    const file = path.join(ROOT, 'reports/mutation', partName(scope, part), 'mutation.json');
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : undefined;
}

/* One scope's verdict, printed and summarised; the floors it leaves behind, raised on --update. */
function settle(scope, floors, update) {
    const parts = Array.from({ length: PARTS[scope] }, (_, i) => readPart(scope, i + 1));
    const result = scoreOf(wholeReport(scope, parts));
    const verdict = judge(floors, scope, result.score);
    console.log(verdict.message);
    const md = summary(scope, result, verdict.floor);
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
    else console.log(md);
    if (!update) return { ok: verdict.ok, floors };
    const next = raise(floors, scope, result.score);
    console.log(
        `${FLOOR_FILE}: ${scope} ${floors[scope] ?? 'new'} -> ${next[scope]} (raised only).`,
    );
    return { ok: true, floors: next };
}

function main(argv) {
    const named = argv.find(a => !a.startsWith('--')) ?? '';
    if (named !== 'all' && !(named in SCOPES)) {
        console.error(
            `usage: mutation-floor.mjs <all|${Object.keys(SCOPES).join('|')}> [--update]`,
        );
        process.exit(2);
    }
    const update = argv.includes('--update');
    const floorFile = path.join(ROOT, FLOOR_FILE);
    let floors = parseFloors(fs.readFileSync(floorFile, 'utf8'));
    let ok = true;
    for (const scope of named === 'all' ? Object.keys(SCOPES) : [named]) {
        try {
            const settled = settle(scope, floors, update);
            floors = settled.floors;
            ok &&= settled.ok;
        } catch (error) {
            // one scope that can't be scored must not hide the others' scores: said, and red
            const why = error instanceof Error ? error.message : String(error);
            console.error(why);
            if (process.env.GITHUB_STEP_SUMMARY)
                fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${why}\n\n`);
            ok = false;
        }
    }
    if (update) fs.writeFileSync(floorFile, `${JSON.stringify(floors, null, 2)}\n`);
    if (!ok) process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main(process.argv.slice(2));
}
