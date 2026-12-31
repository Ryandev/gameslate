import {
    EnginePluginOpener,
    CLOSE_AFTER_MS,
} from '../packages/daemon/src/plugins/engine-opener.js';
import {
    loadRigPlugins,
    newRigRoot,
    rigMemory,
    StepClock,
    writeRigPlugin,
} from '../packages/daemon/src/testing/open-rig.js';

/* The child of tests/plugin-close-memory.test.ts: the opener as the daemon ships it, run by plain
 * `node` with no `--expose-gc`. It opens some plugins whose scripts hold data, closes them, and prints
 * the process's own memory at each step as one JSON line. */

const PLUGINS = 6;
const mb = (n: number) => n / 1048576;
/* what lives outside V8's heap: where the engines' WebAssembly memories are */
const external = () => mb(process.memoryUsage().external);

async function main(): Promise<void> {
    const root = newRigRoot();
    const ids = Array.from({ length: PLUGINS }, (_, i) => `plug${i}`);
    for (const id of ids)
        writeRigPlugin(root, {
            id,
            game: `${id}-game`,
            code: { top: "const data = Array.from({ length: 120000 }, (_, i) => 'item-' + i);" },
        });
    const loaded = await loadRigPlugins(root);
    const clock = new StepClock();
    const opener = new EnginePluginOpener({
        loaded: () => loaded,
        log: () => undefined,
        clock,
    });
    const hadGcFlag = 'gc' in globalThis;
    const baseline = external();
    for (const id of ids) {
        const opened = await opener.open(id);
        if (!opened.success) throw new Error(`${id} did not open: ${opened.kind}`);
    }
    /* the variant where each plugin made a session and was polled before it ended: the memory must
     * come back whatever the sessions held */
    if (process.argv[2] === 'polled')
        for (const id of ids) {
            const session = opener.createSession(
                { pluginId: id, gameId: `${id}-game` },
                rigMemory(),
            );
            if (!session) throw new Error(`${id} declined a session`);
            for (let i = 0; i < 5; i++) session.poll();
            session.close();
        }
    const open = external();
    clock.advance(CLOSE_AFTER_MS);
    const states = ids.map(id => opener.stateOf(id));
    /* V8 frees the buffers a collection found a moment after it, on its own threads */
    await new Promise(resolve => setTimeout(resolve, 300));
    const after = external();
    /* the opener still works after the close */
    const reopened = await opener.open('plug0');
    process.stdout.write(
        `${JSON.stringify({ hadGcFlag, baseline, open, after, states, reopened: reopened.success })}\n`,
    );
    process.exit(0);
}

void main();
