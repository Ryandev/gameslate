import { describe, expect, it } from 'vitest';
import { refusedUnderQuota, systemBlocksFor, upstreamErrorMessage } from './llm-proxy.js';

describe('upstreamErrorMessage', () => {
    it("reads Anthropic's error message, or falls back to the raw body", () => {
        expect(
            upstreamErrorMessage(
                '{"type":"error","error":{"type":"rate_limit_error","message":"Not allowed"}}',
            ),
        ).toBe('Not allowed');
        expect(upstreamErrorMessage('  plain text  ')).toBe('plain text');
        expect(upstreamErrorMessage('{"other":1}')).toBe('{"other":1}');
        expect(upstreamErrorMessage('')).toBe('');
    });
});

describe('refusedUnderQuota', () => {
    it('is a refusal only while both usage windows have room', () => {
        expect(refusedUnderQuota({ utilization5h: 0.11, utilization7d: 0.49 })).toBe(true);
        expect(refusedUnderQuota({ utilization5h: 1, utilization7d: 0.49 })).toBe(false);
        expect(refusedUnderQuota({ utilization5h: 0.2, utilization7d: 0.97 })).toBe(false);
    });
});

describe('systemBlocksFor', () => {
    it('adds the Claude Code identity line only for a subscription token', () => {
        expect(systemBlocksFor('sk-ant-api-x', 'Be brief.')).toBe('Be brief.');
        expect(systemBlocksFor('sk-ant-oat-x', 'Be brief.')).toEqual([
            { type: 'text', text: "You are Claude Code, Anthropic's official CLI for Claude." },
            { type: 'text', text: 'Be brief.' },
        ]);
        expect(systemBlocksFor('sk-ant-oat-x', '')).toHaveLength(1);
    });
});
