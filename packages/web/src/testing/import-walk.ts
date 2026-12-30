import { guardNotNull } from '@mabelguide/sdk';
import fs from 'node:fs';
import path from 'node:path';

/*
 * The app's modules a set of roots reaches through their relative imports, for tests that hold
 * a boundary by what a feature's code can reach (SETTINGS-53's prompt, ITEMS-46's report).
 */

/** The app's own modules `text` imports (relative imports, resolved to their .ts or .tsx). */
export function localImports(file: string, text = fs.readFileSync(file, 'utf8')): string[] {
    /* `from '…'`, a side-effect `import '…'` and a dynamic `import('…')` */
    const specs = [...text.matchAll(/(?:from\s+|import\s*\(?\s*)'(\.[^']+)'/g)].map(
        m => m[1] ?? '',
    );
    return specs.map(spec => {
        const base = path.resolve(path.dirname(file), spec.replace(/\.js$/, ''));
        const found = ['.ts', '.tsx'].map(ext => base + ext).find(f => fs.existsSync(f));
        guardNotNull(found, () => `${file} imports ${spec}, which isn't a .ts or .tsx file`);
        return found;
    });
}

/** Every module the root files reach, the roots included (absolute paths). */
export function reachedModules(roots: readonly string[]): string[] {
    const seen = new Set<string>();
    const todo = [...roots];
    for (let file = todo.pop(); file !== undefined; file = todo.pop()) {
        if (seen.has(file)) continue;
        seen.add(file);
        todo.push(...localImports(file));
    }
    return [...seen];
}
