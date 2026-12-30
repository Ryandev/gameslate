/*
 * Ties the acceptance criteria in docs/specs/ to the tests that hold them (docs/specs/README.md).
 * A criterion is a line `- **AREA-NN** …`; a test holds it by naming the id in its title or in a
 * comment beside its check. Pure functions plus one that reads the tree, so the test can feed
 * both made-up and real input. The plugin template carries this file unchanged
 * (packages/sdk/template/tools/), so a game's own criteria are held the same way.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/**
 * A criterion id, as text for a pattern: a capital letter, then capitals and digits, a dash, a number.
 * The one place it is written; every tool that reads ids builds on it. No `\d`: `git grep -E` reads it too.
 */
export const ID_PREFIX = '[A-Z][A-Z0-9]*';
export const SPEC_ID = `${ID_PREFIX}-[0-9]{2,}`;

const CRITERION_LINE = new RegExp(`^- \\*\\*(${SPEC_ID})\\*\\* `);
/* a promise not built yet, in italics: no test holds it, but its file is no empty one */
const PLANNED_LINE = new RegExp(`^- _(${SPEC_ID})\\b`);
/* a list line whose bold words start like an id, however it is written; a date has no letter */
const ID_LIKE_LINE =
    /^\s*(?:[-*+]|\d+\.) +\*\*((?=[\d-]*[A-Za-z])[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*-\d+)\b/;

/** The criteria a spec file defines, in order. */
export const criteriaIn = markdown => idsOn(CRITERION_LINE, markdown);

/** The ids a spec file only promises, in order. */
export const plannedIn = markdown => idsOn(PLANNED_LINE, markdown);

function idsOn(pattern, markdown) {
    const ids = [];
    for (const line of markdown.split('\n')) {
        const m = pattern.exec(line);
        if (m?.[1]) ids.push(m[1]);
    }
    return ids;
}

/**
 * The list lines that look like a criterion and aren't read as one, as "file:line: text". A line
 * about a criterion some spec defines ("**DEMO-01, 02:** how it is tested") is no fault. Why:
 * 170 criteria whose prefix held a digit were passed over in silence until 2026-12-30.
 */
function unreadableIn(spec, defined) {
    return spec.text.split('\n').flatMap((line, i) => {
        if (CRITERION_LINE.test(line)) return [];
        const id = ID_LIKE_LINE.exec(line)?.[1];
        return id && !defined.has(id) ? [`${spec.file}:${i + 1}: ${line.trim()}`] : [];
    });
}

/** Ids in a file's text whose prefix is one the specs use (`ITEMS-03`), so other ids don't count. */
export function referencesIn(text, prefixes) {
    if (prefixes.length === 0) return [];
    const re = new RegExp(`\\b(?:${prefixes.join('|')})-\\d{2,}\\b`, 'g');
    return [...new Set(text.match(re) ?? [])];
}

/**
 * specs: { file, text }[]; holders: { file, text }[]. Returns criteria no holder names, ids a
 * holder names that no spec defines, ids two spec lines define, id-like lines it can't read, and
 * the spec files that hold no criterion, built or planned.
 */
export function traceSpecs(specs, holders) {
    const defined = new Map();
    const duplicated = [];
    for (const spec of specs) {
        for (const id of criteriaIn(spec.text)) {
            if (defined.has(id)) duplicated.push(id);
            defined.set(id, spec.file);
        }
    }
    const prefixes = [...new Set([...defined.keys()].map(id => id.replace(/-\d{2,}$/, '')))];
    const heldBy = new Map();
    const unknown = [];
    for (const h of holders) {
        for (const id of referencesIn(h.text, prefixes)) {
            if (!defined.has(id)) unknown.push(`${id} in ${h.file}`);
            heldBy.set(id, [...(heldBy.get(id) ?? []), h.file]);
        }
    }
    const unheld = [...defined.keys()].filter(id => !heldBy.has(id));
    const unreadable = specs.flatMap(spec => unreadableIn(spec, defined));
    const empty = specs
        .filter(spec => [...criteriaIn(spec.text), ...plannedIn(spec.text)].length === 0)
        .map(spec => spec.file);
    return { defined, heldBy, unheld, unknown, duplicated, unreadable, empty };
}

/* Files that may hold a criterion: vitest files and the offline/live UI checks; not this tool's
 * own test, whose made-up ids aren't criteria. */
const HOLDER = /(\.test\.tsx?$)|(^tools\/ui-(check|baselines)[\w-]*\.mjs$)/;
const OWN_TEST = /(^|\/)spec-trace\.test\.ts$/;

/** Reads the repo at root (tracked and new, not ignored files) and traces it. */
export function traceRepo(root) {
    const listed = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
        cwd: root,
        encoding: 'utf8',
    })
        .split('\n')
        .filter(f => f !== '' && fs.existsSync(path.join(root, f)));
    const read = f => ({ file: f, text: fs.readFileSync(path.join(root, f), 'utf8') });
    const specs = listed.filter(f => /^docs\/specs\/(?!README)[\w-]+\.md$/.test(f)).map(read);
    const holders = listed.filter(f => HOLDER.test(f) && !OWN_TEST.test(f)).map(read);
    return { ...traceSpecs(specs, holders), specFiles: specs.length };
}
