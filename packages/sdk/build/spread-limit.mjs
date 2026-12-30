import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

/*
 * The core's QuickJS sandbox refuses a call of more than 65535 arguments; Node takes far more, so
 * `Math.min(...xs)` over a big map passes vitest and fails in the sandbox (DK64's Frantic Factory,
 * 2026-12-06). The build refuses every call whose argument count is the length of an array:
 * a spread argument, and `.apply` (also as `['apply']` and `apply.call`), `Reflect.apply` and
 * `Reflect.construct` with a list that isn't an array literal.
 *
 * A site whose length the code fixes (a triangle's corners) stays only with a block comment
 * `spread-ok: <why>` on the line directly above its statement. A statement here is also a function,
 * class, `export default` or class property declaration. The marker covers the calls that start on
 * that statement's first line, its own and those of statements nested on the same line
 * (`for (…) f(...xs)`), and nothing on later lines: not a loop body, not an arrow's body. A marker
 * needs a reason, and one that marks nothing is refused.
 *
 * The plugin's own source is read, not the bundle: esbuild drops plain comments, so the marker
 * wouldn't reach the bundle. Only the modules that put code into the bundle are read (esbuild's
 * metafile), and not those under node_modules: a dependency can't be marked.
 */

const MARKER = /^\/\*\s*spread-ok\b:?\s*(.*?)\s*\*\/$/s;
const LIMIT =
    "the sandbox refuses a call of more than 65535 arguments: fold or append by loop (extent, append from '@mabelguide/sdk'), or mark a statement whose spread stays small with /* spread-ok: <why> */ on the line directly above";

const lineAt = (source, pos) => source.getLineAndCharacterOfPosition(pos).line + 1;
const lineOf = (source, node) => lineAt(source, node.getStart(source));

/* what a marker can lead */
const isStatement = node =>
    (node.kind >= ts.SyntaxKind.FirstStatement && node.kind <= ts.SyntaxKind.LastStatement) ||
    ts.isFunctionDeclaration(node) ||
    ts.isClassDeclaration(node) ||
    ts.isExportAssignment(node) ||
    ts.isPropertyDeclaration(node);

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

/* `object.name` or `object['name']`, parentheses skipped: `{ object, name }`, or undefined */
function memberOf(expression) {
    const e = ts.skipParentheses(expression);
    if (ts.isPropertyAccessExpression(e)) return { object: e.expression, name: e.name.text };
    if (ts.isElementAccessExpression(e) && ts.isStringLiteralLike(e.argumentExpression))
        return { object: e.expression, name: e.argumentExpression.text };
    return undefined;
}

/* the list `call` spreads into a call through apply or Reflect: `{ rule, list }`, or undefined */
function appliedList(call) {
    const member = memberOf(call.expression);
    if (!member) return undefined;
    const object = ts.skipParentheses(member.object);
    const onReflect = ts.isIdentifier(object) && object.text === 'Reflect';
    const args = call.arguments;
    if (onReflect && member.name === 'apply') return { rule: 'Reflect.apply', list: args[2] };
    if (onReflect && member.name === 'construct')
        return { rule: 'Reflect.construct', list: args[1] };
    if (member.name === 'apply') return { rule: '.apply with an argument list', list: args[1] };
    if (member.name === 'call' && memberOf(object)?.name === 'apply')
        return { rule: '.apply.call with an argument list', list: args[2] };
    return undefined;
}

/** Sites in `source` that pass an array's length of arguments: `{ node, call, rule }`. */
function unboundedSites(source) {
    const found = [];
    const visit = node => {
        if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
            for (const arg of node.arguments ?? [])
                if (ts.isSpreadElement(arg))
                    found.push({ node: arg, call: node, rule: 'a spread argument' });
        }
        if (ts.isCallExpression(node)) {
            const applied = appliedList(node);
            if (applied?.list && !isFixedList(applied.list))
                found.push({ node: applied.list, call: node, rule: applied.rule });
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
}

/* the spread-ok marker on the line directly above one of the statements whose first line `site`'s
 * call starts on: `{ pos, reason }`, or undefined */
function markerOf(source, site) {
    const statements = statementsOf(source, site.node);
    const first = statements[0];
    if (first === undefined || lineOf(source, site.call) !== lineOf(source, first))
        return undefined;
    for (const statement of statements) {
        const ranges = ts.getLeadingCommentRanges(source.text, statement.getFullStart()) ?? [];
        for (const range of ranges) {
            if (lineAt(source, range.end) !== lineOf(source, statement) - 1) continue;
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

function scriptKindOf(file) {
    if (/\.tsx$/.test(file)) return ts.ScriptKind.TSX;
    if (/\.[cm]?ts$/.test(file)) return ts.ScriptKind.TS;
    if (/\.jsx$/.test(file)) return ts.ScriptKind.JSX;
    if (/\.[cm]?js$/.test(file)) return ts.ScriptKind.JS;
    throw new Error(`${file}: not a script the spread check can read`);
}

/**
 * The problems in one source file, each `<file>:<line>: <what>`: unmarked sites, markers without
 * a reason and markers that mark nothing. `file` names it in the messages. Throws on a file that
 * doesn't parse: a misparse can hide a spread.
 */
export function spreadProblems(file, text) {
    const source = ts.createSourceFile(
        file,
        text,
        ts.ScriptTarget.Latest,
        true,
        scriptKindOf(file),
    );
    const [syntax] = source.parseDiagnostics;
    if (syntax)
        throw new Error(
            `${file}:${lineAt(source, syntax.start)}: the spread check can't parse it: ${ts.flattenDiagnosticMessageText(syntax.messageText, ' ')}`,
        );
    const problems = [];
    const used = new Set();
    for (const site of unboundedSites(source)) {
        const marker = markerOf(source, site);
        if (!marker) {
            problems.push({ line: lineOf(source, site.node), text: `${site.rule}: ${LIMIT}` });
            continue;
        }
        if (used.has(marker.pos)) continue;
        used.add(marker.pos);
        if (!marker.reason)
            problems.push({
                line: lineAt(source, marker.pos),
                text: 'a spread-ok marker needs a reason: /* spread-ok: <why it stays small> */',
            });
    }
    for (const pos of markerPositions(source))
        if (!used.has(pos))
            problems.push({
                line: lineAt(source, pos),
                text: 'a spread-ok marker that marks no spread, .apply or Reflect call: it goes on the line directly above the statement',
            });
    return problems.sort((a, b) => a.line - b.line).map(p => `${file}:${p.line}: ${p.text}`);
}

/* modules read as code, not data an esbuild loader bundles (JSON, text) */
const CODE = /\.([cm]?[jt]sx?)$/;

/**
 * What to tell the author when the plugin code in `modules` (absolute paths) calls with an
 * unbounded argument count: a heading and every problem, or undefined. Files are named relative
 * to `baseDir`.
 */
export function findUnboundedCalls(modules, baseDir) {
    const own = modules.filter(m => CODE.test(m) && !m.split(path.sep).includes('node_modules'));
    const problems = own.flatMap(m =>
        spreadProblems(path.relative(baseDir, m), fs.readFileSync(m, 'utf8')),
    );
    if (problems.length === 0) return undefined;
    return `plugin code calls with an unbounded argument count:\n${problems.map(p => `  ${p}`).join('\n')}`;
}
