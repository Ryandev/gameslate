import type { OpenResult, PluginOpener } from '../plugins/plugin-opener.js';

/** An opener that counts the plugins asked for, and may do something in the middle of the open
 * (a test blocks the game there) or refuse it. A plugin held (a wrapped game) is counted too. */
export class FakeOpener implements PluginOpener {
    readonly asked: string[] = [];
    /** the game each ask named, if it named one */
    readonly askedGames: Array<string | undefined> = [];
    /** the holds taken and not let go */
    held = 0;

    constructor(
        private readonly during: (pluginId: string) => void = () => {},
        private readonly refuses = false,
    ) {}

    open(pluginId: string, gameId?: string): Promise<OpenResult> {
        this.asked.push(pluginId);
        this.askedGames.push(gameId);
        this.during(pluginId);
        if (this.refuses) return Promise.resolve({ success: false, kind: 'not-loaded' });
        const hold = () => this.holdWhileRead();
        return Promise.resolve({ success: true, kind: 'opened', value: { pluginId, hold } });
    }

    holdWhileRead(): () => void {
        this.held++;
        let released = false;
        return () => {
            if (released) return;
            released = true;
            this.held--;
        };
    }
}

/** Lets every promise a reader's open step awaits settle (fake timers don't run `setTimeout`). */
export async function settle(): Promise<void> {
    for (let i = 0; i < 50; i++) await Promise.resolve();
}
