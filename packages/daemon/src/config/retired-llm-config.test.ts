import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { retiredLlmConfigNotice } from './retired-llm-config.js';

describe('a leftover llm.json', () => {
    it('is named once at startup as no longer used, pointing to Settings → Chat AI', () => {
        const dir = mkdtempSync(path.join(os.tmpdir(), 'gs-llm-retired-'));
        writeFileSync(path.join(dir, 'llm.json'), '{}');
        const notice = retiredLlmConfigNotice(dir);
        expect(notice).toContain(path.join(dir, 'llm.json'));
        expect(notice).toContain('no longer used');
        expect(notice).toContain('Settings → Chat AI');
    });

    it('says nothing when there is none', () => {
        const dir = mkdtempSync(path.join(os.tmpdir(), 'gs-llm-retired-'));
        expect(retiredLlmConfigNotice(dir)).toBeNull();
    });
});
