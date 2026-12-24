import { createRunner } from './extractRun.js';
import type { MapJobReply } from './mapJob.js';
import { loadQuickJsFromBytes } from './quickJsBrowser.js';

/*
 * The extraction Worker's wiring: a job to open, then a place at a time, each with its progress and
 * one reply (extractRun.ts does the work). A Worker takes its policy from its own response's
 * headers, not the page's `<meta>` CSP, which Pages can't set: the boundary is the sandbox
 * (QuickJS, no host function but the input reads), and the page stopping this Worker on a timeout.
 */
const post = (reply: MapJobReply): void => self.postMessage(reply);
const run = createRunner({
    loadQuickJs: loadQuickJsFromBytes,
    onProgress: (done, total) => post({ type: 'progress', done, total }),
    onPart: files => post({ type: 'part', files }),
});
self.onmessage = (ev: MessageEvent<unknown>) => {
    void run(ev.data).then(post);
};
