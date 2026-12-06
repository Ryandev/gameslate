import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

/*
 * The core's QuickJS sandbox refuses a call of more than 65535 arguments; Node takes far more, so
 * `Math.min(...xs)` over a big map passes vitest and fails in the sandbox (DK64's Frantic Factory,
 * 2026-12-06). The build refuses every call whose argument count is the length of an array:
 * a spread argument, and `x.apply(t, list)`, `Reflect.apply(fn, t, list)` and
 * `Reflect.construct(C, list)` with a list that isn't an array literal. A site whose length the
 * code fixes (a triangle's corners) stays only with a block comment `spread-ok: <why>` on the line
 * above its statement. The marker covers that statement and any enclosing statement that starts on
 * the same line (`for (…) f(...xs)`), not a loop body on later lines. These are gameslate-n64's
 * rules (its plugin/spread-limit.test.ts, 2026-12-06), so its markers carry over unchanged.
 *
 * The plugin's own source is read, not the bundle: esbuild drops plain comments, so the marker
 * wouldn't reach the bundle. Only the modules that put code into the bundle are read (esbuild's
 * metafile), and not those under node_modules: a dependency can't be marked.
 */

const MARKER = /^\/\*\s*spread-ok\b:?\s*(.*?)\s*\*\/$/s;
const LIMIT =
    "the sandbox refuses a call of more than 65535 arguments: fold or append by loop (extent, append from '@gameslate/sdk'), or mark a statement whose spread stays small with /* spread-ok: <why> */ on the line above";

const lineOf = (source, node) =>
    source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;

const isStatement = node =>
    node.kind >= ts.SyntaxKind.FirstStatement && node.kind <= ts.SyntaxKind.LastStatement;

/* the statement `node` is in, and any enclosing one that starts on the same line */
function statementsOf(source, node) {
    const found = [];
    for (let n = node.parent; n !== undefined && !ts.isSourceFile(n); n = n.parent) {
        if (!isStatement(n)) continue;
        const first = found[0];
        if (first !== undefined && lineOf(source, n) !== lineOf(source, first)) break;
        found.push(n);
    }
    return found;
}

/* a list whose length is fixed in the source: an array literal without spreads */
const isFixedList = node =>
    ts.isArrayLiteralExpression(node) && !node.elements.some(e => ts.isSpreadElement(e));

/* the list `.apply`, `Reflect.apply` or `Reflect.construct` spreads into a call, if it has one */
function appliedList(call) {
    const callee = call.expression;
    if (!ts.isPropertyAccessExpression(callee)) return undefined;
    const name = callee.name.text;
    const onReflect = ts.isIdentifier(callee.expression) && callee.expression.text === 'Reflect';
    if (onReflect && name === 'apply') return { rule: 'Reflect.apply', list: call.arguments[2] };
    if (onReflect && name === 'construct')
        return { rule: 'Reflect.construct', list: call.arguments[1] };
    if (name === 'apply') return { rule: '.apply with an argument list', list: call.arguments[1] };
    return undefined;
}

/** Sites in `source` that pass an array's length of arguments: `{ node, rule }`. */
function unboundedSites(source) {
    const found = [];
    const visit = node => {
        if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
            for (const arg of node.arguments ?? [])
                if (ts.isSpreadElement(arg)) found.push({ node: arg, rule: 'a spread argument' });
        }
        if (ts.isCallExpression(node)) {
            const applied = appliedList(node);
            if (applied?.list && !isFixedList(applied.list))
                found.push({ node: applied.list, rule: applied.rule });
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
}

/* the spread-ok marker leading one of `site`'s statements: `{ pos, reason }`, or undefined */
function markerOf(source, site) {
    for (const statement of statementsOf(source, site)) {
        const ranges = ts.getLeadingCommentRanges(source.text, statement.getFullStart()) ?? [];
        for (const range of ranges) {
            const match = MARKER.exec(source.text.slice(range.pos, range.end));
            if (match) return { pos: range.pos, reason: match[1] ?? '' };
        }
    }
    return undefined;
}

/* the positions of every spread-ok comment in `source`; every token is visited (getChildren,
 * not forEachChild), since a comment after `(` is trivia of the parenthesis, not of a node */
function markerPositions(source) {
    const found = new Set();
    const collect = ranges => {
        for (const range of ranges ?? [])
            if (MARKER.test(source.text.slice(range.pos, range.end))) found.add(range.pos);
    };
    const visit = node => {
        collect(ts.getLeadingCommentRanges(source.text, node.pos));
        collect(ts.getTrailingCommentRanges(source.text, node.end));
        for (const child of node.getChildren(source)) visit(child);
    };
    visit(source);
    return found;
}

/**
 * The problems in one source file, each `<file>:<line>: <what>`: unmarked sites, markers without
 * a reason and markers that mark nothing. `file` names it in the messages.
 */
export function spreadProblems(file, text) {
    const kind = /\.[cm]?tsx?$/.test(file) ? ts.ScriptKind.TS : ts.ScriptKind.JS;
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
    const lineAt = pos => source.getLineAndCharacterOfPosition(pos).line + 1;
    const problems = [];
    const used = new Set();
    for (const site of unboundedSites(source)) {
        const marker = markerOf(source, site.node);
        if (!marker) {
            problems.push({ line: lineOf(source, site.node), text: `${site.rule}: ${LIMIT}` });
            continue;
        }
        if (used.has(marker.pos)) continue;
        used.add(marker.pos);
        if (!marker.reason)
            problems.push({
                line: lineAt(marker.pos),
                text: 'a spread-ok marker needs a reason: /* spread-ok: <why it stays small> */',
            });
    }
    for (const pos of markerPositions(source))
        if (!used.has(pos))
            problems.push({
                line: lineAt(pos),
                text: 'a spread-ok marker that marks no spread, .apply or Reflect call: it goes on the line above the statement',
            });
    return problems.sort((a, b) => a.line - b.line).map(p => `${file}:${p.line}: ${p.text}`);
}

/* modules read as code, not data an esbuild loader bundles (JSON, text) */
const CODE = /\.([cm]?[jt]sx?)$/;

/**
 * Throws, listing every problem, when the plugin code in `modules` (absolute paths) calls with an
 * unbounded argument count. Files are named relative to `baseDir`.
 */
export function checkSpreadLimit(modules, baseDir) {
    const own = modules.filter(m => CODE.test(m) && !m.split(path.sep).includes('node_modules'));
    const problems = own.flatMap(m =>
        spreadProblems(path.relative(baseDir, m), fs.readFileSync(m, 'utf8')),
    );
    if (problems.length)
        throw new Error(
            `plugin code calls with an unbounded argument count:\n${problems.map(p => `  ${p}`).join('\n')}`,
        );
}
