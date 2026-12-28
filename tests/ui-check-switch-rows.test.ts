import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * Every option row (`OptionToggle`) is a switch, not a button (SETTINGS-505): a check that looks
 * one up with getByRole('button', ...) waits for ever (the Thinkpad's demo, all five games). This
 * reads the checks and the labels the rows carry, and fails on any check that names a row's label
 * as a button. The checks themselves run only in the demo (Thinkpad); this holds their lookups.
 */
const root = path.resolve(import.meta.dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
const walk = (dir: string): string[] =>
    fs
        .readdirSync(path.join(root, dir), { withFileTypes: true })
        .flatMap(e =>
            e.isDirectory()
                ? walk(path.join(dir, e.name))
                : e.name.endsWith('.tsx') || e.name.endsWith('.ts')
                  ? [path.join(dir, e.name)]
                  : [],
        );

/** The words of every option row the app draws: a literal label, or a named constant's. */
function rowLabels(): string[] {
    const sources = walk('packages/web/src').filter(f => !/\.test\./.test(f));
    const labels = new Set<string>();
    for (const f of sources) {
        const text = read(f);
        for (const m of text.matchAll(/<OptionToggle[^>]*?\blabel=(?:"([^"]+)"|\{([A-Z_]+)\})/gs)) {
            if (m[1]) labels.add(m[1]);
            else if (m[2]) {
                const c = new RegExp(`const ${m[2]}\\s*=\\s*'([^']+)'`).exec(
                    sources.map(read).join('\n'),
                );
                if (c?.[1]) labels.add(c[1]);
            }
        }
    }
    return [...labels];
}

/** What a check names as a button: a string or regex literal, or the one a `const` holds. */
function namedAsButton(file: string): string[] {
    const text = read(file);
    const out: string[] = [];
    for (const m of text.matchAll(/getByRole\('button',\s*\{\s*name:\s*([^,}]+)/g)) {
        const expr = (m[1] ?? '').trim();
        const literal = /^'([^']*)'$|^\/(.*)\/$/.exec(expr);
        if (literal) out.push(literal[1] ?? literal[2] ?? '');
        else {
            const c = new RegExp(`const ${expr}\\s*=\\s*(?:'([^']*)'|/(.*)/)`).exec(text);
            if (c) out.push(c[1] ?? c[2] ?? '');
        }
    }
    return out;
}

describe('SETTINGS-505: the checks find an option row as a switch', () => {
    const labels = rowLabels();
    const checks = fs
        .readdirSync(path.join(root, 'tools'))
        .filter(f => /^ui-check.*\.mjs$/.test(f))
        .map(f => path.join('tools', f));

    it('reads the labels of the rows the app draws', () => {
        expect(labels).toContain('Build maps from your game files');
        expect(labels).toContain('Let other devices on this network connect');
    });

    it.each(checks)('%s does not look an option row up as a button', file => {
        for (const named of namedAsButton(file)) {
            /* a short name ('Check', 'Cancel') is a real button that a row's words merely contain */
            const hit =
                named.length < 12
                    ? undefined
                    : labels.find(l => l.includes(named) || new RegExp(named).test(l));
            expect(
                hit,
                `${file} names "${named}" as a button, but it is a switch row`,
            ).toBeUndefined();
        }
    });
});
