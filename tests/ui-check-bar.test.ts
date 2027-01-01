import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * tools/ui-check-bar.mjs takes SHELL-16's bounds from the sdk's own .ts source, which plain Node
 * loads only while the file strips to JavaScript: its imports types only, and Node 22.18 or later.
 * Vitest would transform the import itself, so the check loads the tool in Node, as ui:demo does;
 * a value import added to theme-colours.ts fails here, in yarn check, not at a release's verify.
 */
describe('the bar check', () => {
    it('loads in plain Node, sdk bounds and all', () => {
        const tool = path.resolve(__dirname, '../tools/ui-check-bar.mjs');
        const run = spawnSync(
            process.execPath,
            ['--input-type=module', '-e', `await import(${JSON.stringify(tool)})`],
            { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
        );
        expect(run.stderr).toBe('');
        expect(run.status).toBe(0);
    });
});

describe('the logo on a narrow phone', () => {
    const css = readFileSync(path.resolve(__dirname, '../packages/web/src/styles.css'), 'utf8');
    /* the demo has no game with a logo, so the rule's breakpoint is held on the stylesheet's text too */
    it('SHELL-80: under 402 px the logo is clipped and its place has no minimum width', () => {
        const rule = /@media \(max-width: 401px\) \{([^@]*?)\n\}/.exec(css);
        expect(rule).not.toBeNull();
        const body = rule?.[1] ?? '';
        expect(body).toMatch(/\.fm-topbar-logo \{\s*min-width: 0;/);
        expect(body).toMatch(/\.fm-topbar-logo \.fm-logo \{[^}]*clip-path: inset\(50%\)/);
    });
});
