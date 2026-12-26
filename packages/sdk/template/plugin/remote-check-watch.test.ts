import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { watchForStop } from '../tools/remote-check-watch.mjs';

/* the laptop's watchdog (REMOTE-17): cancels when its pipe from the check closes without "done" */

function watched() {
    const stdin = new PassThrough();
    const cancels: number[] = [];
    const finished = watchForStop(stdin, () => void cancels.push(cancels.length + 1));
    return { stdin, cancels, finished };
}

describe('the watchdog', () => {
    it('REMOTE-17: cancels once when the pipe closes without done (the check was stopped)', async () => {
        const { stdin, cancels, finished } = watched();
        stdin.end();
        await finished;
        expect(cancels).toEqual([1]);
    });

    it('REMOTE-17: cancels when the pipe breaks', async () => {
        const { stdin, cancels, finished } = watched();
        stdin.destroy(new Error('boom'));
        await finished;
        expect(cancels).toEqual([1]);
    });

    it('REMOTE-17: never cancels a run that said done, even when done arrives in pieces', async () => {
        const { stdin, cancels, finished } = watched();
        stdin.write('do');
        stdin.end('ne\n');
        await finished;
        expect(cancels).toEqual([]);
    });
});
