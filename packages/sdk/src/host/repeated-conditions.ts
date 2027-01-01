/*
 * The conditions a catalogue writes out word for word more than once (TEMPLATE-35). Each copy is
 * built, written and read again at every load of the plugin; one named in the catalogue's
 * `conditions` is there once (NAMEDCOND-01).
 */

export interface RepeatedCondition {
    /** the length of the condition as it is written */
    letters: number;
    times: number;
    /** where it stands first: `itemGuide.3.rows.0.revealWhen` */
    at: string;
}

export interface RepeatedConditions {
    /** letters of every copy but the first */
    letters: number;
    /** the one whose copies take the most letters */
    worst?: RepeatedCondition;
}

/* made of other conditions; one that names a single thing is no longer than its name would be */
const isCompound = (value: object): boolean => 'any' in value || 'all' in value || 'not' in value;

const copiesOf = ({ letters, times }: RepeatedCondition): number => letters * (times - 1);

export function repeatedConditions(catalogue: unknown): RepeatedConditions {
    const met = new Map<string, RepeatedCondition>();
    const visit = (value: unknown, at: string): void => {
        if (typeof value !== 'object' || value === null) return;
        if (isCompound(value)) {
            const written = JSON.stringify(value);
            const before = met.get(written);
            if (before !== undefined) {
                /* what is inside it is in the count already */
                before.times += 1;
                return;
            }
            met.set(written, { letters: written.length, times: 1, at });
        }
        for (const [key, child] of Object.entries(value)) visit(child, at ? `${at}.${key}` : key);
    };
    visit(catalogue, '');
    let letters = 0;
    let worst: RepeatedCondition | undefined;
    for (const condition of met.values()) {
        if (condition.times === 1) continue;
        letters += copiesOf(condition);
        if (worst === undefined || copiesOf(condition) > copiesOf(worst)) worst = condition;
    }
    return worst === undefined ? { letters } : { letters, worst };
}
