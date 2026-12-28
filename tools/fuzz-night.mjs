#!/usr/bin/env node
/*
 * The nightly property run's two small jobs (.github/workflows/fuzz.yml, docs/specs/fuzz.md):
 *
 *   node tools/fuzz-night.mjs seed [<override>]       prints the night's seed
 *   node tools/fuzz-night.mjs runs [<override>]       prints the runs per property
 *   node tools/fuzz-night.mjs report <seed> <log> <out dir>
 *       reads the failing run's log and writes <out dir>/title and <out dir>/body
 *
 * The log holds what a parser was fed, so the report never copies its text: only the seed, the
 * names of fuzz test files and hex (FUZZ-04).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_HEX_CHARS = 4000;
const MAX_INPUTS = 10;
const TEXT_FALLBACK_BYTES = 1000;

/** The UTC date as a number: 2026-12-25 is 20261225 (FUZZ-02). */
export function nightlySeed(now = new Date()) {
    return Number(now.toISOString().slice(0, 10).replaceAll('-', ''));
}

/** A seed override from a manual run: a positive whole number or it is refused. */
export function chooseSeed(override, now = new Date()) {
    if (override === undefined || override === '') return nightlySeed(now);
    const n = Number(override);
    if (!Number.isSafeInteger(n) || n < 1) throw new Error(`not a seed: ${override}`);
    return n;
}

const DEFAULT_RUNS = 5000;

/** The runs per property from a manual run: a positive whole number or it is refused. */
export function chooseRuns(override) {
    if (override === undefined || override === '') return DEFAULT_RUNS;
    const n = Number(override);
    if (!Number.isSafeInteger(n) || n < 1) throw new Error(`not a run count: ${override}`);
    return n;
}

/** True when vitest found no file to run: the night's own error, not a found input (FUZZ-07). */
export function selectedNothing(log) {
    return log.includes('No test files found');
}

const hexOf = bytes => Buffer.from(bytes).toString('hex').slice(0, MAX_HEX_CHARS);

/** Each byte array fast-check printed as a counterexample, as hex; else the line's text as hex. */
export function counterexamples(log) {
    const out = [];
    for (const line of log.split('\n')) {
        const at = line.indexOf('Counterexample:');
        if (at < 0) continue;
        const text = line.slice(at);
        const arrays = [...text.matchAll(/(?:Uint8Array|Buffer)(?:\.from)?\(\[([\d,\s]*)\]\)/g)];
        if (arrays.length === 0) {
            out.push(hexOf(Buffer.from(text, 'utf8').subarray(0, TEXT_FALLBACK_BYTES)));
        }
        for (const m of arrays) {
            const numbers = (m[1] ?? '')
                .split(',')
                .map(s => s.trim())
                .filter(s => s !== '')
                .map(Number);
            out.push(hexOf(numbers.map(n => n & 0xff)));
        }
        if (out.length >= MAX_INPUTS) break;
    }
    return out.slice(0, MAX_INPUTS);
}

/** The fuzz test files on the log's `FAIL` lines (the verbose reporter also prints passing ones). */
export function failingFiles(log) {
    const names = new Set();
    for (const line of log.split('\n')) {
        if (!/^\s*FAIL\b/.test(line)) continue;
        const name = line.match(/([\w./-]+\.fuzz\.test\.ts)/)?.[1];
        if (name !== undefined && !name.startsWith('/') && !name.includes('..')) names.add(name);
    }
    return [...names].sort();
}

export function failureReport(seed, log) {
    if (selectedNothing(log)) throw new Error('no property tests selected');
    const inputs = counterexamples(log);
    const files = failingFiles(log);
    const body = [
        `The nightly property run failed with seed ${seed}.`,
        '',
        `Run it again: \`GAMESLATE_FUZZ_SEED=${seed} GAMESLATE_FUZZ_RUNS=<the nightly count> yarn vitest run <file>\`.`,
        '',
        'Failing files:',
        ...(files.length ? files.map(f => `- ${f}`) : ['- (none named in the log)']),
        '',
        'Shrunk inputs, as hex:',
        ...(inputs.length ? inputs.map(h => `- \`${h}\``) : ['- (none printed in the log)']),
        '',
        'Write each as a regression test beside the parser, then close this issue.',
    ].join('\n');
    return { title: `fuzz: ${seed}`, body };
}

function main(argv) {
    const [mode, ...rest] = argv;
    if (mode === 'seed') {
        process.stdout.write(`${chooseSeed(rest[0])}\n`);
    } else if (mode === 'runs') {
        process.stdout.write(`${chooseRuns(rest[0])}\n`);
    } else if (mode === 'report') {
        const [seed, logFile, outDir] = rest;
        if (seed === undefined || logFile === undefined || outDir === undefined)
            throw new Error('usage: fuzz-night.mjs report <seed> <log> <out dir>');
        const report = failureReport(chooseSeed(seed), readFileSync(logFile, 'utf8'));
        mkdirSync(outDir, { recursive: true });
        writeFileSync(path.join(outDir, 'title'), report.title);
        writeFileSync(path.join(outDir, 'body'), report.body);
    } else {
        throw new Error(
            'usage: fuzz-night.mjs seed [<override>] | runs [<override>] | report <seed> <log> <out dir>',
        );
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
