/* Marks each top-level `const X = <call>` of the compiled lib/ as pure, so a plugin's bundler drops a schema nothing
 * uses, and with it the zod it is built from (TEMPLATE-44). Plain node, run by prepack after tsc. The sdk's schemas are
 * built at the top of their file; unmarked, a bundler must run every such call, cannot tell it has no effect, and keeps
 * all of zod (about 129 KB) for any one import.
 *
 * What it marks: a top-level const, let or var whose initialiser holds a call (or is an object or array written out
 * around calls) and where each call that runs at load is zod's, this package's own, or a built-in's (Object).
 * This package's own is a schema builder listed here, or a name made or imported from a file of the package; a name
 * of another package is never one, even when it is called like a builder, and a list written out is not a name a
 * chain may start from.
 * Only a list written out directly (an array literal of schemas, or a call spelled out in the file) is recognised: a list
 * built any other way (a name bound elsewhere, a spread of one, a call that returns a list) is taken for a schema, so a
 * push onto it at the top of a file may be marked and then dropped: don't write one.
 * What it leaves alone, and says why in `skipped`: a `new`, an `await`, a call made at once (an IIFE), and a call on a
 * name imported from `node:` or another package, whose effects are not known here. A file the package lists in
 * `sideEffects` is not touched. A second run changes nothing: what the first wrote is an IIFE, which is skipped. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

export const PURE_MARK = '/* @__PURE__ */';
/* `const X = CALL` becomes `const X = PURE (() => CALL)()`: the mark is on a call with no arguments, so a bundler that
 * drops it need not look at what CALL is given. The mark on CALL itself would keep any argument it cannot prove
 * effect-free: `STATE_LIMITS.idChars` (a property of a local object) is one, and it kept all of zod. */
const WRAP_OPEN = `${PURE_MARK} (() => (`;
const WRAP_CLOSE = '))()';

/* The name a call chain starts from (`z` in `z.object({}).strict()`), or null when it starts at anything else. */
function chainRoot(expression) {
    let node = expression;
    for (;;) {
        if (ts.isIdentifier(node)) return node.text;
        if (
            ts.isCallExpression(node) ||
            ts.isPropertyAccessExpression(node) ||
            ts.isElementAccessExpression(node) ||
            ts.isNonNullExpression(node) ||
            ts.isParenthesizedExpression(node)
        ) {
            node = node.expression;
        } else {
            return null;
        }
    }
}

/* Where each top-level name comes from: 'zod', 'package' (a relative import), 'foreign' (any other import). */
function importOrigins(sourceFile) {
    const origins = new Map();
    for (const statement of sourceFile.statements) {
        if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) {
            continue;
        }
        const from = statement.moduleSpecifier.text;
        let origin = 'foreign';
        if (from === 'zod') origin = 'zod';
        else if (from.startsWith('.')) origin = 'package';
        const clause = statement.importClause;
        if (clause === undefined) continue;
        if (clause.name !== undefined) origins.set(clause.name.text, { origin, name: 'default' });
        const bindings = clause.namedBindings;
        if (bindings === undefined) continue;
        if (ts.isNamespaceImport(bindings)) origins.set(bindings.name.text, { origin, name: '*' });
        else {
            for (const element of bindings.elements) {
                /* the name where it comes from, when imported under another (`X as Id`) */
                origins.set(element.name.text, {
                    origin,
                    name: (element.propertyName ?? element.name).text,
                });
            }
        }
    }
    return origins;
}

/* The sdk's own functions that only build a schema (each returns one and does nothing else). A call on any other
 * name is left alone: marking drops the call when its result is unused, and with it any effect it had (a
 * `list.push('x')` at the top of a file would be lost). */
export const SCHEMA_BUILDERS = new Set([
    'buildConditionSchema',
    'boundedId',
    'boundedText',
    'boundedRecord',
    'supportShape',
    'record',
    'textField',
    'playerText',
    'plainText',
    'lookText',
    'retiredPinField',
    'charsAtMost',
    'perPanel',
    'FileName',
]);

/* The names a call chain may start from: zod, a schema builder, a schema made in this file, or a schema of another
 * file of the package (named ...Schema or ...Shape). `own` holds the names this file has marked or aliased so far. */
function mayStartChain(root, origins, own) {
    const imported = origins.get(root);
    if (imported?.origin === 'zod') return true;
    /* a name from another package is not ours, whatever it is called: `import { record } from 'some-log'` */
    if (imported?.origin === 'foreign') return false;
    if (SCHEMA_BUILDERS.has(root) || own.has(root)) return true;
    if (imported?.origin !== 'package') return false;
    return (
        SCHEMA_BUILDERS.has(imported.name) ||
        /^[A-Z][A-Za-z0-9]*(Schema|Shape)$/.test(imported.name)
    );
}

/* Why this initialiser is left unmarked, or null when it is to be marked. Every call that runs when the file loads
 * (not one inside a function, which runs later) must start from a name mayStartChain accepts. */
function whySkipped(initialiser, origins, own) {
    let why = null;
    let calls = 0;
    const visit = node => {
        if (why !== null || ts.isFunctionLike(node) || ts.isClassLike(node)) return;
        if (ts.isNewExpression(node)) why = 'new';
        else if (ts.isAwaitExpression(node) || ts.isYieldExpression(node)) why = 'await';
        else if (ts.isCallExpression(node)) {
            calls += 1;
            let callee = node.expression;
            while (ts.isParenthesizedExpression(callee)) callee = callee.expression;
            const root = chainRoot(callee);
            if (ts.isFunctionExpression(callee) || ts.isArrowFunction(callee)) why = 'iife';
            else if (root === null) why = 'unknown callee';
            else if (!mayStartChain(root, origins, own)) why = `not a schema call: ${root}`;
        }
        ts.forEachChild(node, visit);
    };
    visit(initialiser);
    if (why === null && calls === 0) return 'not a call';
    return why;
}

/* The source with each markable top-level call marked. `skipped` lists `{ name, why }` for each call left alone. */
export function annotatePure(source, fileName = 'file.js') {
    const sourceFile = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
    const origins = importOrigins(sourceFile);
    const edits = [];
    const marked = [];
    const skipped = [];
    const own = new Set();
    for (const statement of sourceFile.statements) {
        if (!ts.isVariableStatement(statement)) continue;
        for (const declaration of statement.declarationList.declarations) {
            const initialiser = declaration.initializer;
            if (initialiser === undefined || !ts.isIdentifier(declaration.name)) continue;
            const name = declaration.name.text;
            const start = initialiser.getStart(sourceFile);
            const why = whySkipped(initialiser, origins, own);
            if (why !== null) {
                if (why !== 'not a call') skipped.push({ name, why });
                /* an alias of a schema (`const Id = CatalogueIdSchema`) starts chains as that schema does */
                if (ts.isIdentifier(initialiser) && mayStartChain(initialiser.text, origins, own)) {
                    own.add(name);
                }
                continue;
            }
            edits.push(
                { position: start, text: WRAP_OPEN },
                { position: initialiser.end, text: WRAP_CLOSE },
            );
            /* a list is not a schema: `parts.push(z.number())` is an effect, not a chain */
            if (!ts.isArrayLiteralExpression(initialiser)) own.add(name);
            marked.push({
                name,
                root: ts.isCallExpression(initialiser)
                    ? chainRoot(initialiser.expression)
                    : 'literal',
            });
        }
    }
    let output = source;
    /* from the end, so an earlier position is still where it was */
    for (const edit of edits.sort((first, second) => second.position - first.position)) {
        output = `${output.slice(0, edit.position)}${edit.text}${output.slice(edit.position)}`;
    }
    return { output, marked, skipped };
}

function sideEffectFiles(packageDir) {
    const pkg = JSON.parse(fs.readFileSync(path.join(packageDir, 'package.json'), 'utf8'));
    const listed = Array.isArray(pkg.sideEffects) ? pkg.sideEffects : [];
    return new Set(listed.map(entry => path.resolve(packageDir, entry)));
}

function* jsFiles(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) yield* jsFiles(full);
        else if (entry.name.endsWith('.js')) yield full;
    }
}

/* Marks every .js of libDir in place (not a file the package lists in sideEffects). Returns what it did. */
export function annotateLib(libDir, packageDir = path.dirname(libDir)) {
    const keep = sideEffectFiles(packageDir);
    const report = { files: 0, marked: [], skipped: [] };
    for (const file of jsFiles(libDir)) {
        if (keep.has(file)) continue;
        const { output, marked, skipped } = annotatePure(fs.readFileSync(file, 'utf8'), file);
        const relative = path.relative(libDir, file);
        for (const item of marked) report.marked.push({ file: relative, ...item });
        for (const item of skipped) report.skipped.push({ file: relative, ...item });
        if (output !== fs.readFileSync(file, 'utf8')) {
            fs.writeFileSync(file, output);
            report.files += 1;
        }
    }
    return report;
}

if (
    process.argv[1] !== undefined &&
    path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
    const report = annotateLib(path.join(process.cwd(), 'lib'));
    process.stdout.write(
        `annotate-pure: ${report.marked.length} calls marked in ${report.files} files\n`,
    );
}
