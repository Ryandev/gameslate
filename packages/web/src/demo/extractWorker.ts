import { runJob } from './extractRun.js';
import type { MapJobReply } from './mapJob.js';
import { loadQuickJsFromBytes } from './quickJsBrowser.js';

/*
 * The extraction Worker's wiring: one job in, its progress and one reply out (extractRun.ts does
 * the work). A Worker takes its policy from its own response's headers, not the page's `<meta>`
 * CSP, which Pages can't set: the boundary is the sandbox (QuickJS, no host function but the
 * input reads), and the page stopping this Worker on a timeout.
 */
const post = (reply: MapJobReply): void => self.postMessage(reply);
self.onmessage = (ev: MessageEvent<unknown>) => {
    void runJob(ev.data, {
        loadQuickJs: loadQuickJsFromBytes,
        onProgress: (done, total) => post({ type: 'progress', done, total }),
        onPart: files => post({ type: 'part', files }),
    }).then(post);
};
