import { describe, expect, it } from 'vitest';
import { contextNotInStrip } from './app-props.js';

describe('ITEMS-09: contextNotInStrip', () => {
    it.each([
        ['no strip: the label shows', 'Adult', null, 'Adult'],
        ['the strip says it: dropped', 'Day 1', { label: 'Day 1', right: '06:00' }, ''],
        ['in another case or field', 'Day 1', { label: 'Clock', detail: 'DAY 1 · 06:00' }, ''],
        ['the strip says something else', 'Adult', { label: 'Day 1' }, 'Adult'],
        ['no label', '', { label: 'Day 1' }, ''],
    ])('%s', (_name, label, strip, out) => {
        expect(contextNotInStrip(label, strip)).toBe(out);
    });
});
