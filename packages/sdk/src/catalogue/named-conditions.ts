import { collectReferences } from '../condition.js';
import type { Catalogue } from './catalogue.js';
import { conditionSites } from './sites.js';

/* The pack contract check for `{ ref }` conditions and the catalogue's `conditions` table. */

/** `{ ref }` names that nothing in the table answers, wherever they're used. */
function unknownRefProblems(cat: Catalogue): string[] {
    const table = cat.conditions ?? {};
    return conditionSites(cat).flatMap(([where, cond]) =>
        collectReferences(cond)
            .refs.filter(name => !Object.hasOwn(table, name))
            .map(name => `${where}: unknown condition "${name}"`),
    );
}

/** One problem per name that, through the names it refers to, refers back to itself. */
function cycleProblems(table: NonNullable<Catalogue['conditions']>): string[] {
    const problems: string[] = [];
    const done = new Set<string>();
    const visit = (name: string, path: string[]): void => {
        if (path.includes(name)) {
            problems.push(
                `condition cycle: ${[...path.slice(path.indexOf(name)), name].join(' -> ')}`,
            );
            return;
        }
        const cond = table[name];
        if (cond === undefined || done.has(name)) return;
        for (const next of collectReferences(cond).refs) visit(next, [...path, name]);
        done.add(name);
    };
    for (const name of Object.keys(table)) visit(name, []);
    return problems;
}

export function namedConditionProblems(cat: Catalogue): string[] {
    return [...unknownRefProblems(cat), ...cycleProblems(cat.conditions ?? {})];
}
