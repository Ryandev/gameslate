import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

/*
 * Plugin code holds no type assertion (`x as T`, `<T>x`), only `as const`: an assertion tells the
 * compiler to trust a shape nothing checked, which the core refuses with ESLint
 * (`consistent-type-assertions`). Plugin repos have no ESLint, and an `as` reached Donkey Kong 64's
 * code (2026-12-06), so the build refuses one. Narrow the value or parse it with zod instead.
 *
 * As with the spread check (spread-limit.mjs), only the modules that put code into the bundle are
 * read, not those under node_modules, nor tests or declaration files.
 */

const ADVICE =
    'plugin code takes no type assertions (only `as const`): narrow the value, or parse it with zod';

/* `const` as a type: the `as const` and `<const>x` that freeze a literal */
const isConst = type =>
    ts.isTypeReferenceNode(type) &&
    ts.isIdentifier(type.typeName) &&
    type.typeName.text === 'const';

/**
 * The type assertions in one source file, each `<file>:<line>: <what>`. `file` names it in the
 * messages and says how to parse it. Throws on a file that doesn't parse: a misparse can hide one.
 */
export function typeAssertionProblems(file, text) {
    const kind = /\.tsx$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
    const lineOf = pos => source.getLineAndCharacterOfPosition(pos).line + 1;
    const [syntax] = source.parseDiagnostics;
    if (syntax)
        throw new Error(
            `${file}:${lineOf(syntax.start)}: the type-assertion check can't parse it: ${ts.flattenDiagnosticMessageText(syntax.messageText, ' ')}`,
        );
    const problems = [];
    const visit = node => {
        if (
            (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) &&
            !isConst(node.type)
        ) {
            const type = node.type.getText(source);
            const form = ts.isAsExpression(node) ? `as ${type}` : `<${type}>`;
            problems.push(`${file}:${lineOf(node.getStart(source))}: ${form}: ${ADVICE}`);
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    return problems;
}

/* TypeScript sources a plugin ships: not declarations, not tests */
const OWN_TS = /(?<!\.d)\.[cm]?tsx?$/;
const TEST = /\.(test|spec)\.[cm]?tsx?$/;

/**
 * What to tell the author when the plugin code in `modules` (absolute paths) holds a type
 * assertion: a heading and every one, or undefined. Files are named relative to `baseDir`.
 */
export function findTypeAssertions(modules, baseDir) {
    const own = modules.filter(
        m => OWN_TS.test(m) && !TEST.test(m) && !m.split(path.sep).includes('node_modules'),
    );
    const problems = own.flatMap(m =>
        typeAssertionProblems(path.relative(baseDir, m), fs.readFileSync(m, 'utf8')),
    );
    if (problems.length === 0) return undefined;
    return `plugin code holds type assertions:\n${problems.map(p => `  ${p}`).join('\n')}`;
}
