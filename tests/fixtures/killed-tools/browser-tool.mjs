/* A stand-in for a tool of `yarn ui:demo` with a real Chromium open (DEMO-91): the browser is launched as the tool
 * launches it (`withoutOwnSignals`), beside a daemon it stops on a signal. argv: the root (as every-game-tool.mjs),
 * the port, a file it writes once the browser is open. */
import fs from 'node:fs';
import { chromium } from 'playwright';
import { startOpenDaemon } from '../../../tools/demo-open-daemon.mjs';
import { withoutOwnSignals } from '../../../tools/demo-webkit.mjs';
import { stopOnSignals } from '../../../tools/stop-on-signals.mjs';

const [root, port, opened] = process.argv.slice(2);
const signals = stopOnSignals();
await startOpenDaemon({
    root,
    plugin: 'stand-in',
    port: Number(port),
    onStarting: (stop, force) => signals.add(stop, force),
});
const browser = await withoutOwnSignals(chromium).launch();
signals.add(() => browser.close());
fs.writeFileSync(opened, 'open');
setInterval(() => {}, 1000);
