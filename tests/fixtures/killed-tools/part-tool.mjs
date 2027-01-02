/* A stand-in for `yarn ui:demo`'s shell and main-game parts in a test (DEMO-90): the real `partMaker` over the real
 * `startDemo` and the real session script copied into the made-up root, with a browser made up and a check that
 * never ends, so the tool waits to be killed. argv: the root (with tools/ and dist/mabel-demo.mjs), the port. */
import path from 'node:path';
import { partMaker } from '../../../tools/demo-part.mjs';
import { startDemo } from '../../../tools/demo-daemon.mjs';
import { stopOnSignals } from '../../../tools/stop-on-signals.mjs';

const [root, port] = process.argv.slice(2);
const signals = stopOnSignals();
const part = partMaker({
    launch: async () => ({ raw: null, close: async () => {} }),
    chromium: null,
    nextPort: async () => Number(port),
    signals,
    expect: () => {},
    outDir: root,
    start: (game, at, _session, hooks) =>
        startDemo(game, at, path.join(root, 'tools', 'demo-session.mjs'), hooks),
});
setInterval(() => {}, 1000);
/* a part that fails because it was killed is the run's to record: the signal's own exit follows */
await part('stand-in', 'no-such-game', () => new Promise(() => {}))
    .run()
    .catch(() => {});
