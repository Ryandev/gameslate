/* A stand-in for `yarn ui:demo`'s game parts in a test (DEMO-86): the same calls for its signals and its daemons
 * (gameParts with the real startOpenDaemon), with browsers and pages made up, the first page never answering so
 * the tool waits to be killed. argv: the root holding dist/mabel-demo.mjs and dist/plugins/stand-in, the port. */
import { gameParts } from '../../../tools/ui-check-every-game.mjs';
import { stopOnSignals } from '../../../tools/stop-on-signals.mjs';

const [root, port] = process.argv.slice(2);
const signals = stopOnSignals();
const [part] = gameParts([{ id: 'stand-in', version: '1.0.0', games: [{ id: 'game-one' }] }], {
    root,
    launch: async () => ({ raw: null, close: async () => {} }),
    chromium: null,
    safari: null,
    nextPort: async () => Number(port),
    expect: () => {},
    pagesOf: () => ({ claim: () => new Promise(() => {}) }),
    signals,
});
setInterval(() => {}, 1000);
await part.run();
