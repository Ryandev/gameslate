import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { findLocalEnv, requireLocalEnv, sshTargetHost } from '../tools/local-env.mjs';

function envFile(text: string): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-local-env-'));
    const file = path.join(dir, '.env.local');
    fs.writeFileSync(file, text);
    return file;
}

const NO_FILE = path.join(os.tmpdir(), 'gs-local-env-absent', '.env.local');

describe('findLocalEnv', () => {
    it('reads a value from the file, skipping comments and quotes', () => {
        const file = envFile('# the PC\nGAMESLATE_PC="gamer@pc.local"\nPD_SRC=/src/pd\n');
        expect(findLocalEnv('GAMESLATE_PC', {}, file)).toBe('gamer@pc.local');
        expect(findLocalEnv('PD_SRC', {}, file)).toBe('/src/pd');
    });
    it('lets the environment override the file', () => {
        const file = envFile('PD_SRC=/from/file\n');
        expect(findLocalEnv('PD_SRC', { PD_SRC: '/from/env' }, file)).toBe('/from/env');
    });
    it('is undefined when neither has it, or the file is absent', () => {
        expect(findLocalEnv('PD_SRC', {}, envFile('OTHER=1\n'))).toBeUndefined();
        expect(findLocalEnv('PD_SRC', {}, envFile('PD_SRC=\n'))).toBeUndefined();
        expect(findLocalEnv('PD_SRC', {}, NO_FILE)).toBeUndefined();
    });
});

describe('requireLocalEnv', () => {
    it('returns a set value', () => {
        expect(requireLocalEnv('GAMESLATE_PC', 'the PC', { GAMESLATE_PC: 'me@pc' }, NO_FILE)).toBe(
            'me@pc',
        );
    });
    it('throws naming the variable and its purpose when missing', () => {
        expect(() => requireLocalEnv('GAMESLATE_PC', 'the gaming PC', {}, NO_FILE)).toThrow(
            /GAMESLATE_PC is not set \(the gaming PC\).*\.env\.local/,
        );
    });
});

describe('sshTargetHost', () => {
    it('drops the user from an ssh target', () => {
        expect(sshTargetHost('gamer@pc.local')).toBe('pc.local');
        expect(sshTargetHost('pc.local')).toBe('pc.local');
    });
});
