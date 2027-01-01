import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/* deploy/install-chimeraos.sh's last step; the Node it puts there first is put-node-on-pc.test.ts's */

const SCRIPT = fs.readFileSync(
    fileURLToPath(new URL('../deploy/install-chimeraos.sh', import.meta.url)),
    'utf8',
);

describe("the ChimeraOS installer's last step", () => {
    it('PAIRING-52: ends by asking `mabel install-open`, over its own SSH session, so it prints the link and opens nothing', () => {
        const remote = SCRIPT.slice(SCRIPT.indexOf("<<'REMOTE'"));
        const lines = remote.split('\n');
        const status = lines.findIndex(l => l.trim() === '[ "$answered" = 1 ]');
        expect(status).toBeGreaterThan(-1);
        /* after Mabel answered, and the last thing the remote script does */
        const after = lines
            .slice(status + 1)
            .filter(l => l.trim() !== '' && l.trim() !== 'REMOTE' && !l.startsWith('#'));
        /* a daemon that stops answering after the status loop must not fail the whole install */
        expect(after).toEqual([
            '"$HOME/.local/bin/mabel" install-open || echo "Mabel couldn\'t say whether to open its page: open http://localhost:4310/ on this PC, or the link above."',
        ]);
    });
});
