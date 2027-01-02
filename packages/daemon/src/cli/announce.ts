import { currentOs } from '@mabelguide/sources';
import type { LoadedPlugins } from '../plugins/loader.js';
import type { MabelDaemon } from '../server.js';
import { openPage } from '../tray/windows-tray.js';
import { pageToOpen, startupNotices, statusLines } from './commands.js';
import { PRODUCT_NAME } from '../brand.js';

/* the start lines in the console, and the page opened when the launcher asks (WINDOWS-13) */
export function announceStart(
    start: {
        port: number;
        daemon: MabelDaemon;
        plugins: LoadedPlugins;
        firstRun: boolean;
    },
    say: (line: string) => void,
): void {
    const { port, daemon, plugins, firstRun } = start;
    say(`${PRODUCT_NAME} daemon listening on port ${port}`);
    const { network, pairing } = daemon.standing();
    const links = statusLines(network, pairing, port, currentOs().mabelCommand());
    for (const line of [...links, ...startupNotices(process.env)]) say(line);
    say(
        `  Plugins: ${plugins.plugins.map(p => `${p.manifest.id} ${p.manifest.version}`).join(', ') || 'none'}`,
    );
    const page = pageToOpen(process.env, port, currentOs().desktop, firstRun);
    if (page) openPage(page, say);
}
