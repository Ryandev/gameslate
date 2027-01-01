import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

/*
 * A plugin's live code runs none of the sdk's schemas: the core validates every answer with its own
 * copy, and a schema run inside the sandbox is built there first (every schema it names, and the ones
 * those name) and costs the sandbox's memory and start time for a check nobody reads (TEMPLATE-30).
 * So live.js's own modules take no value import of an sdk `...Schema`, a type (`import type`) being
 * free. `zod` for a plugin's own small shape is not refused: the guest parses with it itself.
 *
 * Like the spread check (spread-limit.mjs), only the plugin's own modules that put code into the
 * bundle are read: not node_modules, the sdk, tests or declaration files. A build of assets.ts is
 * not checked: extraction jobs run in sandboxes of their own.
 */

const SDK = '@mabelguide/sdk';
const SCHEMA_NAME = /Schema$/;
const ADVICE =
    "the sdk's schemas run in the core, not in a plugin's live code: drop the import (a type comes with `import type`)";

const isSdk = specifier => ts.isStringLiteral(specifier) && specifier.text === SDK;
/* the name a specifier takes from the sdk (`A` of `A as B`) */
const nameOf = specifier => (specifier.propertyName ?? specifier.name).text;
const schemaSpecifiers = specifiers =>
    specifiers.filter(el => !el.isTypeOnly && SCHEMA_NAME.test(nameOf(el)));

const isSchemaOf = (node, namespaces) =>
    ts.isPropertyAccessExpression(node) &&
    ts.isIdentifier(node.expression) &&
    namespaces.has(node.expression.text) &&
    SCHEMA_NAME.test(node.name.text);

/* what the statements take from the sdk as values: the specifiers named like a schema, and the
 * names of namespace imports (whose members are read later) */
function sdkValueBindings(statements) {
    const named = [];
    const namespaces = new Set();
    for (const node of statements) {
        if (node.moduleSpecifier === undefined || !isSdk(node.moduleSpecifier)) continue;
        if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly) {
            const bindings = node.importClause?.namedBindings;
            if (bindings === undefined) continue;
            if (ts.isNamespaceImport(bindings)) namespaces.add(bindings.name.text);
            else named.push(...schemaSpecifiers(bindings.elements));
        } else if (ts.isExportDeclaration(node) && !node.isTypeOnly) {
            const exported = node.exportClause;
            if (exported !== undefined && ts.isNamedExports(exported))
                named.push(...schemaSpecifiers(exported.elements));
        }
    }
    return { named, namespaces };
}

/* the source file; throws on one that doesn't parse, as a misparse could hide an import */
function parse(file, text) {
    const kind = /\.tsx$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
    const [syntax] = source.parseDiagnostics;
    if (syntax) {
        const line = source.getLineAndCharacterOfPosition(syntax.start).line + 1;
        throw new Error(
            `${file}:${line}: the schema check can't parse it: ${ts.flattenDiagnosticMessageText(syntax.messageText, ' ')}`,
        );
    }
    return source;
}

/**
 * The sdk schemas one source file takes as values, each `<file>:<line>: <name>: <advice>`. `file` names
 * it in the messages and says how to parse it. Throws on a file that doesn't parse.
 */
export function schemaUseProblems(file, text) {
    const source = parse(file, text);
    const lineOf = pos => source.getLineAndCharacterOfPosition(pos).line + 1;
    const problems = [];
    const report = (node, name) =>
        problems.push(`${file}:${lineOf(node.getStart(source))}: ${name}: ${ADVICE}`);
    const { named, namespaces } = sdkValueBindings(source.statements);
    for (const el of named) report(el, nameOf(el));
    /* a member read off a namespace import (`sdk.CatalogueSchema`) in a value position */
    const visit = node => {
        if (isSchemaOf(node, namespaces)) report(node, node.name.text);
        ts.forEachChild(node, visit);
    };
    visit(source);
    return problems;
}

const OWN_TS = /(?<!\.d)\.[cm]?tsx?$/;
const TEST = /\.(test|spec)\.[cm]?tsx?$/;

/**
 * What to tell the author when the live code in `modules` (absolute paths) imports an sdk schema: a
 * heading and every one, or undefined. Only the modules inside `baseDir` (the plugin's repository) are
 * read; files are named relative to it.
 */
export function findSchemaUses(modules, baseDir) {
    const own = modules.filter(m => {
        const relative = path.relative(baseDir, m);
        return (
            !relative.startsWith('..') &&
            OWN_TS.test(m) &&
            !TEST.test(m) &&
            !m.split(path.sep).includes('node_modules')
        );
    });
    const problems = own.flatMap(m =>
        schemaUseProblems(path.relative(baseDir, m), fs.readFileSync(m, 'utf8')),
    );
    if (problems.length === 0) return undefined;
    return `live code runs the sdk's schemas:\n${problems.map(p => `  ${p}`).join('\n')}`;
}
