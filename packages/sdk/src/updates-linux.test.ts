import { describe, expect, it } from 'vitest';
import { UpdatesResponseSchema, type UpdaterView } from './updates.js';
import { LinuxResultSchema, LinuxUpdatesPartSchema } from './updates-linux.js';

const AT = 1_798_800_000_000;
const result = (outcome: unknown) => ({
    format: 1,
    at: AT,
    asked: 'idle',
    installed: '2.7.0',
    outcome,
});

describe("how an update on Linux went, as the updater's file says it", () => {
    it('LINUXINSTALL-65: takes each outcome with what goes with it, and nothing more or less', () => {
        const outcomes = [
            { kind: 'working', step: 'checking', version: null },
            { kind: 'up-to-date' },
            { kind: 'installed', version: '2.7.0', from: '2.6.1' },
            { kind: 'game-running', version: '2.7.0' },
            { kind: 'switched-off', version: '2.7.0' },
            { kind: 'held', version: '2.7.0' },
            { kind: 'put-back', version: '2.7.0', why: 'interrupted' },
            { kind: 'put-back', version: '2.7.0', why: 'crashed' },
            { kind: 'put-back', version: '2.7.0', why: 'no-answer' },
            { kind: 'half-installed', version: '2.7.0' },
            { kind: 'refused', reason: 'manifest-signature' },
            { kind: 'failed', reason: 'no-answer' },
            { kind: 'failed', reason: 'silent' },
            { kind: 'off', reason: 'not-a-release' },
        ];
        for (const outcome of outcomes) {
            expect(LinuxResultSchema.safeParse(result(outcome)).success, outcome.kind).toBe(true);
            const more = result({ ...outcome, said: 'words from a download' });
            expect(LinuxResultSchema.safeParse(more).success, outcome.kind).toBe(false);
        }
        for (const wrong of [
            { kind: 'exploded' },
            { kind: 'installed', version: '2.7.0' },
            { kind: 'refused', reason: 'because' },
            { kind: 'held', version: 'the newest' },
        ])
            expect(LinuxResultSchema.safeParse(result(wrong)).success).toBe(false);
    });
});

describe("Linux's part of the answer Settings → Updates gets", () => {
    const view: UpdaterView = {
        updater: true,
        installed: '2.7.0',
        on: true,
        lastCheckAt: null,
        status: { kind: 'not-checked' },
        staged: null,
    };
    /* read on its own, so this holds whatever else the whole answer carries */
    const shape = UpdatesResponseSchema.optionsMap.get(true)?.pick({ linux: true });

    it('is one field of it, and Windows leaves it out', () => {
        const linux = { result: null, request: { kind: 'none' } };
        expect(shape?.safeParse({ linux }).success).toBe(true);
        expect(shape?.safeParse({}).success).toBe(true);
        expect(shape?.safeParse({ linux: { result: null } }).success).toBe(false);
        expect(view.linux).toBeUndefined();
    });

    it('says since when a request waits, and for which version when it is a game it waits for', () => {
        const requests = [
            { kind: 'after-game', version: '2.8.0', since: AT },
            { kind: 'waiting', since: AT },
            { kind: 'not-picked-up', since: AT },
        ];
        for (const request of requests) {
            const { since, ...without } = request;
            expect(since).toBe(AT);
            const parsed = (asked: unknown) =>
                LinuxUpdatesPartSchema.safeParse({ result: null, request: asked }).success;
            expect(parsed(request), request.kind).toBe(true);
            expect(parsed(without), request.kind).toBe(false);
        }
    });
});
