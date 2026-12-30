import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import plugin from './live.js';

/*
 * The map offers a toggle only for the categories a pack declares (catalogue.pinCategories), so
 * every category a pack's pin code can emit must be declared, and every declared one needs pins.
 * `validate` checks the registry's pins; this checks the pins an extractor builds on the player's
 * PC, which never reach the built plugin (mabelguide-n64's scan, 2026-12-06). A pack's categories
 * live in its pin-categories.ts (PIN_CATEGORIES), read by both its pins and its pack. This reads the pin code's syntax: a `category:` written as anything but a string
 * literal or PIN_CATEGORIES.<key> fails, since its value can't be checked here. Forwarding a
 * table entry by spread isn't seen; the pack's map test checks the pins it builds.
 */

const PinCategoriesModule = z.object({ PIN_CATEGORIES: z.record(z.string(), z.string()) });

interface PinSourceScan {
    /** categories written as string literals */
    literals: string[];
    /** PIN_CATEGORIES keys written as PIN_CATEGORIES.<key> */
    sharedKeys: string[];
    /** of both, those a pin sets beside a `collectedBy`: the game ticks them */
    ticked: string[];
}

function parse(fileName: string, text: string): ts.SourceFile {
    return ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true);
}

/** Whether a file builds pins: it imports MapLandmark. */
function importsMapLandmark(src: ts.SourceFile): boolean {
    return src.statements.some(
        s =>
            ts.isImportDeclaration(s) &&
            s.importClause?.namedBindings !== undefined &&
            ts.isNamedImports(s.importClause.namedBindings) &&
            s.importClause.namedBindings.elements.some(
                e => (e.propertyName ?? e.name).text === 'MapLandmark',
            ),
    );
}

/** Whether an object literal sets `collectedBy`, itself or in a spread. */
function setsCollectedBy(pin: ts.Node, src: ts.SourceFile): boolean {
    return (
        ts.isObjectLiteralExpression(pin) &&
        pin.properties.some(p =>
            ts.isSpreadAssignment(p)
                ? /\bcollectedBy\b/.test(p.getText(src))
                : p.name?.getText(src) === 'collectedBy',
        )
    );
}

/** Every `category:` an object literal in the file sets, as a category or a shared key. */
function scanPinSource(fileName: string, text: string): PinSourceScan {
    const src = parse(fileName, text);
    const scan: PinSourceScan = { literals: [], sharedKeys: [], ticked: [] };
    const add = (list: 'literals' | 'sharedKeys', category: string, pin: ts.Node): void => {
        scan[list].push(category);
        if (setsCollectedBy(pin, src)) scan.ticked.push(category);
    };
    const visit = (node: ts.Node): void => {
        const name =
            ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)
                ? node.name
                : undefined;
        if (name && ts.isIdentifier(name) && name.text === 'category') {
            const value = ts.isPropertyAssignment(node) ? node.initializer : undefined;
            if (value && (ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value)))
                add('literals', value.text, node.parent);
            else if (
                value &&
                ts.isPropertyAccessExpression(value) &&
                value.expression.getText(src) === 'PIN_CATEGORIES'
            )
                add('sharedKeys', value.name.text, node.parent);
            else {
                const line = src.getLineAndCharacterOfPosition(node.getStart(src)).line + 1;
                throw new Error(
                    `${fileName}:${line}: a pin category must be a string literal or PIN_CATEGORIES.<key>, not \`${node.getText(src)}\``,
                );
            }
        }
        ts.forEachChild(node, visit);
    };
    visit(src);
    return scan;
}

function sourceFiles(dir: string, recursive: boolean): string[] {
    return fs
        .readdirSync(dir, { recursive, encoding: 'utf8' })
        .filter(f => f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.includes('fixtures'))
        .map(f => path.join(dir, f));
}

/* a pack's code is in plugin/<pack id>/, or in plugin/ itself for a plugin of one game */
const ownFolders = plugin.packs.every(p => fs.existsSync(path.join(__dirname, p.id)));
function packDir(id: string): string {
    if (ownFolders) return path.join(__dirname, id);
    if (plugin.packs.length === 1) return __dirname;
    throw new Error(`plugin/${id}/ is missing: with several games, each has its own folder`);
}

/** What a pack folder's pin code (its files that import MapLandmark) writes as categories. */
function scanPackPins(dir: string): PinSourceScan {
    const scans = sourceFiles(dir, true)
        .map(f => [f, fs.readFileSync(f, 'utf8')] as const)
        .filter(([f, text]) => importsMapLandmark(parse(f, text)))
        .map(([f, text]) => scanPinSource(f, text));
    return {
        literals: scans.flatMap(s => s.literals),
        sharedKeys: scans.flatMap(s => s.sharedKeys),
        ticked: scans.flatMap(s => s.ticked),
    };
}

async function sharedPinCategories(dir: string): Promise<Readonly<Record<string, string>>> {
    const file = path.join(dir, 'pin-categories.ts');
    if (!fs.existsSync(file)) return {};
    return PinCategoriesModule.parse(await import(file)).PIN_CATEGORIES;
}

describe('reading pin code', () => {
    const pins = (body: string) =>
        scanPinSource(
            'x.ts',
            `import type { MapLandmark } from '@mabelguide/sdk';\nconst pin = ${body};`,
        );

    it.each([
        ["{ category: 'buoys' }", { literals: ['buoys'], sharedKeys: [], ticked: [] }],
        ['{ category: "buoys" }', { literals: ['buoys'], sharedKeys: [], ticked: [] }],
        ['{ category: `buoys` }', { literals: ['buoys'], sharedKeys: [], ticked: [] }],
        ['{ category: PIN_CATEGORIES.rings }', { literals: [], sharedKeys: ['rings'], ticked: [] }],
        [
            '{ label: "x" } as { category: PinCategory } /* category: "comment" */',
            { literals: [], sharedKeys: [], ticked: [] },
        ],
        [
            "{ category: 'gems', collectedBy: { flag: 'g' } }",
            { literals: ['gems'], sharedKeys: [], ticked: ['gems'] },
        ],
        [
            '{ category: PIN_CATEGORIES.gems, ...(done ? { collectedBy: done } : {}) }',
            { literals: [], sharedKeys: ['gems'], ticked: ['gems'] },
        ],
    ])('reads %s', (body, scan) => {
        expect(pins(body)).toEqual(scan);
    });

    it.each([
        '{ category: pin.category }',
        '{ category: `${kind}s` }',
        '{ category: kindOf(o) }',
        '{ category }',
    ])('refuses %s', body => {
        expect(() => pins(body)).toThrow(/x\.ts:2: a pin category must be/);
    });

    it('counts only the files that import MapLandmark as pin code', () => {
        expect(
            importsMapLandmark(
                parse('a.ts', "import { type MapLandmark, extent } from '@mabelguide/sdk';"),
            ),
        ).toBe(true);
        expect(
            importsMapLandmark(
                parse('b.ts', "/* MapLandmark */ const items = [{ category: 'Rider' }];"),
            ),
        ).toBe(false);
    });
});

/* the shared builders (topdown.ts…) can't know a pack's categories: the pack's own code sets them */
const sharedFiles = ownFolders ? sourceFiles(__dirname, false) : [];
it.each(sharedFiles.map(f => [path.basename(f), f]))(
    'shared %s sets no pin category',
    (_, file) => {
        const scan = scanPinSource(file, fs.readFileSync(file, 'utf8'));
        expect([...scan.literals, ...scan.sharedKeys]).toEqual([]);
    },
);

it.each(plugin.packs.map(p => [p.id, p] as const))(
    '%s declares every pin category its pins can emit',
    async (id, pack) => {
        const dir = packDir(id);
        const shared = await sharedPinCategories(dir);
        const { literals, sharedKeys, ticked } = scanPackPins(dir);
        const unknownKeys = sharedKeys.filter(k => !(k in shared));
        expect(unknownKeys).toEqual([]);
        const emitted = new Set([...literals, ...sharedKeys.flatMap(k => shared[k] ?? [])]);
        const categories = pack.catalogue.pinCategories ?? [];
        const declared = categories.map(c => c.id);
        expect([...emitted].filter(c => !declared.includes(c))).toEqual([]);
        /* a declared toggle with no pins behind it is a toggle that does nothing */
        expect(declared.filter(c => !emitted.has(c))).toEqual([]);
        /* a category whose pins the game ticks says its word: left out, an emblem reads "Opened" */
        const tickedIds = new Set(ticked.map(k => shared[k] ?? k));
        const wordless = categories.filter(c => tickedIds.has(c.id) && c.doneWord === undefined);
        expect(wordless.map(c => c.id)).toEqual([]);
    },
);
