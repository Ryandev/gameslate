import { startDemo, stopDemo } from './demo-daemon.mjs';

/*
 * A part of `yarn ui:demo` for one game (demo-parts.mjs): `check` with a demo of the game and a Chromium of its
 * own. The demo's session is registered with the run's `signals` the moment it is spawned (DEMO-90), so a tool killed
 * while it starts or runs stops it (and through it its daemon and home, DEMO-87); a second signal kills it by its
 * handle (DEMO-89). `start` is the test's own start of a session.
 */
export function partMaker({
    launch,
    chromium,
    nextPort,
    signals,
    expect,
    outDir,
    start = startDemo,
}) {
    return (name, game, check) => ({
        name,
        run: async () => {
            const browser = await launch(chromium);
            try {
                const port = await nextPort();
                let drop = () => {};
                const demo = await start(game, port, undefined, {
                    onSpawn: (stop, force) => {
                        drop = signals.add(stop, force);
                    },
                });
                const where = { game, port, url: `http://localhost:${port}/`, expect, outDir };
                await check(browser, demo, where).finally(async () => {
                    await stopDemo(demo, port);
                    drop();
                });
            } finally {
                await browser.close();
            }
        },
    });
}
