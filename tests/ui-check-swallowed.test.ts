import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * DEMO-74: a ui-check's step whose failure is swallowed hides a break, and a dead one costs its
 * whole timeout in every run (#914: a renamed button cost two minutes a run, unseen). A swallowed
 * wait is fine where the next line judges what it waited for; a swallowed action never is.
 */
const TOOLS = path.resolve(import.meta.dirname, '../tools');
const SWALLOWED =
    /(?:openPanel|openSettingsPage|\.(?:click|tap|fill|press|check|selectOption))\((?:[^()]|\([^()]*\))*\)\s*\.catch\(\(\) => (?:\{\}|undefined|null|false)\)/g;
/* the pop-up only some games have: nothing to press is as good */
const EXPECTED = ['ui-check-guides.mjs: .click({ timeout: 1500 })\n        .catch(() => {})'];

const swallowedIn = (source: string) => [...source.matchAll(SWALLOWED)].map(([text]) => text);

describe('what a ui-check may not swallow', () => {
    it('DEMO-74: no ui-check goes on in silence past an action that failed', () => {
        const found = fs
            .readdirSync(TOOLS)
            .filter(file => /^ui-check-.*\.mjs$/.test(file))
            .flatMap(file =>
                swallowedIn(fs.readFileSync(path.join(TOOLS, file), 'utf8')).map(
                    text => `${file}: ${text}`,
                ),
            );
        expect(found).toEqual(EXPECTED);
    });

    it('DEMO-74: sees one whatever its lines and arguments, and leaves a judged wait alone', () => {
        expect(swallowedIn("await openPanel(page, 'Map').catch(() => {});")).toHaveLength(1);
        expect(swallowedIn('row.last()\n  .click()\n  .catch(() => undefined);')).toHaveLength(1);
        expect(swallowedIn('line.waitFor({ timeout: 5 }).catch(() => {});')).toEqual([]);
        expect(swallowedIn('.click()\n  .then(() => true)\n  .catch(() => false);')).toEqual([]);
    });

    it("DEMO-74: the Doom check's wait for its pins fails when they never come", () => {
        const source = fs.readFileSync(path.join(TOOLS, 'ui-check-demo.mjs'), 'utf8');
        const doom = source.slice(source.indexOf('async function checkDoom('));
        const wait = doom.slice(0, doom.indexOf('const strip ='));
        expect(wait).toContain(".waitFor({ state: 'attached' });");
    });
});
