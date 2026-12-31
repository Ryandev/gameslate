import type { OpenResult, PluginOpener } from '../plugins/plugin-opener.js';

/** An opener that counts the plugins asked for, and may do something in the middle of the open
 * (a test blocks the game there) or refuse it. */
export class FakeOpener implements PluginOpener {
    readonly asked: string[] = [];

    constructor(
        private readonly during: (pluginId: string) => void = () => {},
        private readonly refuses = false,
    ) {}

    open(pluginId: string): Promise<OpenResult> {
        this.asked.push(pluginId);
        this.during(pluginId);
        if (this.refuses) return Promise.resolve({ success: false, kind: 'not-loaded' });
        return Promise.resolve({ success: true, kind: 'opened', value: { pluginId } });
    }
}

/** Lets every promise a reader's open step awaits settle (fake timers don't run `setTimeout`). */
export async function settle(): Promise<void> {
    for (let i = 0; i < 50; i++) await Promise.resolve();
}
