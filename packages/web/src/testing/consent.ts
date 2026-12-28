import type { ConsentPrompt, ConsentState } from '../session/consent-messages.js';

/** A first-time prompt as the daemon sends it to a screen that may answer (SETTINGS-107, 110). */
export const prompt = (over: Partial<ConsentPrompt> = {}): ConsentPrompt => ({
    promptId: 'p1',
    kind: 'first',
    game: { id: 'mm', name: "Majora's Mask" },
    plugin: { id: 'soh', name: 'Ship of Harkinian', version: '0.7.0' },
    program: { name: '2s2h.elf', pid: 4123 },
    file: '~/Games/2ship/2s2h.elf',
    build: { id: 'b1', name: '1.1.2', matchedBy: 'build-id' },
    started: 'through-gameslate',
    warnings: [],
    builds: [],
    canAnswer: true,
    ...over,
});

export const consentState = (over: Partial<ConsentState> = {}): ConsentState => ({
    type: 'consent:state',
    problem: null,
    prompts: [],
    paused: [],
    blockedAllowed: [],
    waiting: [],
    reading: [],
    ...over,
});

export const pausedEntry = (pauseId = 'u1') => ({
    pauseId,
    notNow: false,
    game: { id: 'mm', name: "Majora's Mask" },
    plugin: { id: 'soh', name: 'Ship of Harkinian' },
});
