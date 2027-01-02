import { parentPort, workerData } from 'node:worker_threads';
import { guard } from '@mabelguide/sdk';
import { z } from 'zod';
import { CHECK_KIND, CheckOrderSchema, checkReplyOf } from './install-check-worker.js';
import { OPEN_KIND, OpenOrderSchema, openReplyOf } from './open-plugin-worker.js';
import { PLUGIN_WORKER_KIND } from './plugin-worker.js';

/*
 * The plugin thread's own side (plugin-worker.ts, PLUGINLOAD-48): it takes each request the daemon sends, one after
 * another, runs the check or the open it asks for (the very code the daemon's thread ran, in the same sandboxes, with
 * the same limits) and answers with plain data. The order is read with a schema: all it is given is a folder, a
 * manifest and a version, and it reaches nothing more. It runs until the daemon ends it.
 */

const RequestSchema = z.object({
    request: z.number(),
    order: z.discriminatedUnion('kind', [CheckOrderSchema, OpenOrderSchema]),
});

export const isPluginWorker = (data: unknown): boolean =>
    typeof data === 'object' && data !== null && Reflect.get(data, 'kind') === PLUGIN_WORKER_KIND;

export function runPluginWorker(): void {
    const port = parentPort;
    guard(port, 'not in a worker');
    guard(isPluginWorker(workerData), 'not a plugin thread');
    let turn: Promise<void> = Promise.resolve();
    port.on('message', message => {
        /* a request that can't be read is a fault of the thread, which the daemon sees as its failure */
        const { request, order } = RequestSchema.parse(message);
        turn = turn.then(async () => {
            switch (order.kind) {
                case CHECK_KIND:
                    port.postMessage({ request, reply: await checkReplyOf(order) });
                    return;
                case OPEN_KIND:
                    port.postMessage({ request, reply: await openReplyOf(order) });
                    return;
            }
        });
    });
}
