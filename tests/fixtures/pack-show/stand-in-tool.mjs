/* A stand-in for tools/pack-show.mjs in a test (PACKSHOW-22): the same calls for its own home, its daemon and
 * its signals, then it waits to be killed. argv: the root holding dist/mabel-demo.mjs, the plugin's folder,
 * the port. It says `ready <home>` when the daemon is up. */
import path from 'node:path';
import { startOpenDaemon } from '../../../tools/demo-open-daemon.mjs';
import { makeHome } from '../../../tools/pack-show-home.mjs';
import { stopOnSignals } from '../../../tools/stop-on-signals.mjs';

const [root, pluginDir, port] = process.argv.slice(2);
const signals = stopOnSignals();
const { home } = makeHome({ data: undefined, signals });
await startOpenDaemon({
    root,
    plugin: 'stand-in',
    port: Number(port),
    pluginDir,
    localAssetsDir: path.join(home, 'local-assets'),
    homeDir: home,
    onStarting: stop => signals.add(stop),
});
process.stdout.write(`ready ${home}\n`);
setInterval(() => {}, 1000);
