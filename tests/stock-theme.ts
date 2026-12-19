import fs from 'node:fs';
import path from 'node:path';

const STYLES = path.resolve(import.meta.dirname, '../packages/web/src/styles.css');

/** The web app's stock theme: the variables of its stylesheet's first `:root` block, lower case. */
export function stockTheme(): Map<string, string> {
    const css = fs.readFileSync(STYLES, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const root = /:root\s*\{([^}]*)\}/.exec(css)?.[1];
    if (root === undefined) throw new Error(`no :root block in ${STYLES}`);
    return new Map(
        [...root.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(([, name, value]) => [
            name ?? '',
            (value ?? '').trim().toLowerCase(),
        ]),
    );
}
