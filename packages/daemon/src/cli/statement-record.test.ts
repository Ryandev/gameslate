import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { newKey, signed, statementFile } from '../testing/tester-release.js';
import { checkStatement, UpdateRefused } from '../updates/signed-files.js';
import { FIRST_STATE, writeUpdateState } from '../updates/update-state.js';
import { statementRecordFor } from './statement-record.js';

let root = '';
beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'mabel-statement-record-'));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const HASH = (serial: number) => String(serial).repeat(64).slice(0, 64);

describe('the statement record the daemon builds directly (PLUGINS-107)', () => {
    it('PLUGINS-107: a higher statement.json beside a lower state.json still refuses the older statement', () => {
        const appDir = path.join(root, 'app');
        const update = path.join(appDir, 'update');
        fs.mkdirSync(update, { recursive: true });
        /* the updater's own memory holds serial 2; the record beside the install holds 5 */
        writeUpdateState(update, { ...FIRST_STATE, statement: { serial: 2, sha256: HASH(2) } });
        const record = statementRecordFor({ installedRoot: root }, appDir);
        record.raise({ serial: 5, sha256: HASH(5) });

        expect(record.seen()).toMatchObject({ serial: 5, sha256: HASH(5) });
        expect(fs.existsSync(path.join(root, 'statement.json'))).toBe(true);
        expect(fs.existsSync(path.join(update, 'statement.json'))).toBe(false);

        const rootKey = newKey();
        const older = statementFile(3, null);
        const file = { bytes: older, signature: signed('statement', older, rootKey) };
        expect(() => checkStatement(file, rootKey.publicKey, record.seen(), Date.now())).toThrow(
            UpdateRefused,
        );
        const newer = statementFile(6, null);
        expect(
            checkStatement(
                { bytes: newer, signature: signed('statement', newer, rootKey) },
                rootKey.publicKey,
                record.seen(),
                Date.now(),
            ).serial,
        ).toBe(6);
    });

    it('PLUGINS-107: a later save of the updater’s whole state cannot put an older statement back', () => {
        const update = path.join(root, 'update');
        const record = statementRecordFor({ installedRoot: root }, undefined);
        record.raise({ serial: 5, sha256: HASH(5) });
        writeUpdateState(update, { ...FIRST_STATE, statement: { serial: 2, sha256: HASH(2) } });
        expect(record.seen()?.serial).toBe(5);
        record.raise({ serial: 4, sha256: HASH(4) });
        expect(record.current()?.serial).toBe(5);
    });

    it('PLUGINS-107: where no app folder is named, state.json is read from the install folder’s own update/', () => {
        writeUpdateState(path.join(root, 'update'), {
            ...FIRST_STATE,
            statement: { serial: 7, sha256: HASH(7) },
        });
        expect(statementRecordFor({ installedRoot: root }, undefined).seen()?.serial).toBe(7);
    });

    it('PLUGINS-107: a statement.json that cannot be read is an error, never reset', () => {
        fs.writeFileSync(path.join(root, 'statement.json'), '{not json');
        expect(() => statementRecordFor({ installedRoot: root }, undefined).seen()).toThrow();
        expect(fs.readFileSync(path.join(root, 'statement.json'), 'utf8')).toBe('{not json');
    });
});
