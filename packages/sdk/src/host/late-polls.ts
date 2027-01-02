import type { ProblemContext } from './sandbox-problems.js';
import { PluginFault } from './quickjs-guest-core.js';

/*
 * The late polls of one sandbox that the page isn't told of, because the plugin reads on at once (REPORTS-64). One
 * is told after all when its game can't be read again: until then its page shows its last picture.
 */
export class LatePolls {
    /* games passed over and not read again yet, with their build */
    private readonly passed = new Map<string, string | null>();

    constructor(
        private readonly goesOn: () => boolean,
        private readonly tell: (fault: PluginFault, at: ProblemContext) => void,
    ) {}

    /** Whether a reading that just ended goes on by itself, and so is passed over. */
    passOver(gameId: string, buildId: string | null): boolean {
        if (!this.goesOn()) return false;
        this.passed.set(gameId, buildId);
        return true;
    }

    readAgain(gameId: string): void {
        this.passed.delete(gameId);
    }

    /** The game couldn't be opened again: told now, unless the plugin may still start at once. */
    notRead(gameId: string): void {
        const buildId = this.passed.get(gameId);
        if (buildId === undefined || this.goesOn()) return;
        this.passed.delete(gameId);
        this.tell(new PluginFault('not read again', 'over-time'), {
            call: 'poll',
            gameId,
            buildId,
        });
    }
}
