import { GameStateSchema, findInventoryContradiction, schemaPathShape } from '../index.js';
import type { GameState } from '../index.js';
import type { PluginFault } from './quickjs-guest-core.js';

/* A poll's state checked against the schema, so a plugin can't hand the UI anything else: the state,
 * or the fault `fail` makes of what is wrong with it. */
export function checkedState(
    state: unknown,
    fail: (message: string, path?: string) => PluginFault,
): GameState {
    const parsed = GameStateSchema.safeParse(state);
    if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw fail(
            `invalid state (${issue?.path.join('.')}: ${issue?.message})`,
            issue ? schemaPathShape(GameStateSchema, issue.path) : undefined,
        );
    }
    const contradiction = findInventoryContradiction(parsed.data);
    if (contradiction) throw fail(`invalid state (${contradiction})`);
    return parsed.data;
}
