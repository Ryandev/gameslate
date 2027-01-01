/* Preloaded into the daemon child by tools/measure-daemon.mjs (`node --import`): answers each
 * 'sample' message on the parent's IPC channel with the daemon's own memory and CPU figures, which
 * `ps` can't split into heap, external and array buffers. Developer measurement only: never part of
 * the shipped bundle, and it reads nothing but the process's own counters. */
import v8 from 'node:v8';

process.on('message', message => {
    if (message !== 'sample' || typeof process.send !== 'function') return;
    const heap = v8.getHeapStatistics();
    process.send({
        kind: 'sample',
        memory: process.memoryUsage(),
        cpu: process.cpuUsage(),
        uptimeS: process.uptime(),
        spaces: v8.getHeapSpaceStatistics().map(space => ({
            name: space.space_name,
            size: space.space_size,
            used: space.space_used_size,
        })),
        heap: {
            totalAvailable: heap.total_available_size,
            mallocedMemory: heap.malloced_memory,
            peakMalloced: heap.peak_malloced_memory,
            nativeContexts: heap.number_of_native_contexts,
            detachedContexts: heap.number_of_detached_contexts,
        },
    });
});
