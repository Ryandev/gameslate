import type { GuideContext } from '../prompt/guide-context.js';

/** A guide context for widget tests: no icons, no pins here, nothing asked. */
export function stubGuide(overrides: Partial<GuideContext> = {}): GuideContext {
    return {
        iconFor: () => null,
        iconSrc: () => null,
        itemLabel: id => id,
        pinHere: () => null,
        routeTo: () => undefined,
        locationName: () => undefined,
        isHere: () => false,
        ask: () => undefined,
        keyNames: [],
        ...overrides,
    };
}
