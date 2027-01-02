import { describe, expect, it } from 'vitest';
import type { LandingFrame } from '../tools/ui-check-landing-frames.mjs';
import {
    firstFrameFault,
    firstFrameWithBody,
    framesThatDrewMore,
} from '../tools/ui-check-landing-frames.mjs';

const DARK = 'rgb(18, 19, 17)';
const isDark = (css: string): boolean => css === DARK;
const noBody: LandingFrame = { checking: false, steps: false, bg: DARK, body: false };
const checking: LandingFrame = { checking: true, steps: false, bg: DARK, body: true };
const steps: LandingFrame = { checking: false, steps: true, bg: DARK, body: true };

describe('the landing check judges the first frame that has a body', () => {
    it('PAIRING-149: a frame drawn before the body is read is not judged (the #1644 line)', () => {
        expect(firstFrameFault([noBody, checking], isDark)).toBeNull();
    });
    it('PAIRING-149: judges the first frame that has a body', () => {
        expect(firstFrameWithBody([noBody, noBody, checking, steps])).toBe(checking);
    });
    it('PAIRING-149: a page that shows the checking line first passes', () => {
        expect(firstFrameFault([checking, steps], isDark)).toBeNull();
    });
    it('PAIRING-149: a page that shows the steps first still fails', () => {
        expect(firstFrameFault([noBody, steps, checking], isDark)).toContain('first frame showed');
    });
    it('PAIRING-149: a page that shows both at once still fails', () => {
        const both = { ...checking, steps: true };
        expect(firstFrameFault([both], isDark)).toContain('first frame showed');
    });
    it('PAIRING-149: a first frame with a body but neither part shown still fails', () => {
        const neither = { ...checking, checking: false };
        expect(firstFrameFault([neither], isDark)).toContain('first frame showed');
    });
    it('PAIRING-149: a wrong background on the judged frame fails', () => {
        const light = { ...checking, bg: 'rgb(255, 255, 255)' };
        expect(firstFrameFault([noBody, light], isDark)).toContain('background was');
    });
    it('PAIRING-149: a try that loads is not faulted for a frame with no body, but for the steps', () => {
        expect(framesThatDrewMore([noBody, checking, checking], isDark)).toEqual([]);
        expect(framesThatDrewMore([noBody, checking, steps], isDark)).toEqual([steps]);
    });
    it('PAIRING-149: no frame with a body fails and says so', () => {
        expect(firstFrameFault([noBody], isDark)).toContain('no frame with a body');
        expect(firstFrameFault([], isDark)).toContain('no frame with a body');
    });
});
