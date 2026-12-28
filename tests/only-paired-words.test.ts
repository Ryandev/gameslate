import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');

/* The places that once said an unpaired device may view (PAIRING-80, docs/specs/only-paired.md). */
const PLACES = [
    'PRINCIPLES.md',
    'README.md',
    'tools/site/sections.mjs',
    'packages/sdk/src/pairing.ts',
    'packages/daemon/src/cli/commands.test.ts',
    'packages/web/src/panels/ConnectCard.tsx',
    'packages/daemon/src/http/ws-session.ts',
    'packages/daemon/src/http/routes.ts',
    'tests/principles.test.ts',
    'docs/architecture.md',
    'docs/install-linux-manual.md',
    'docs/plugin-architecture.md',
    'docs/specs/pairing.md',
    'docs/specs/network-access.md',
    'docs/specs/first-run.md',
    'docs/specs/windows-memory.md',
    'docs/specs/windows-installer.md',
    'docs/specs/windows-games.md',
    'docs/specs/reports.md',
];

/* sentences that were true until 2026-12-28 and are not now */
const RETIRED = [
    /may view/i,
    /can see what GameSlate shows/i,
    /Any device on your network can look/i,
    /paired or not \(PAIRING-16\)/i,
    /paired or not, PAIRING-16/i,
    /every device may view/i,
    /Any device may view/i,
    /viewing only/i,
    /Devices on your network can (now )?see your game/i,
];

describe('the words that said an unpaired device may view are gone (PAIRING-80)', () => {
    it.each(PLACES)('PAIRING-80: %s says none of the retired sentences', file => {
        /* a spec's own history lines ("replaced by PAIRING-69 to PAIRING-82") name the old rule on purpose */
        const lines = read(file)
            .split('\n')
            .filter(line => !/replaced by PAIRING-69 to PAIRING-82/.test(line));
        const found = RETIRED.filter(re => lines.some(line => re.test(line)));
        expect(found.map(String)).toEqual([]);
    });
});
