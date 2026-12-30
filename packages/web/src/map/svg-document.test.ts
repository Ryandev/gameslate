// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SVG_TRUSTED_TYPES_POLICY } from '@mabelguide/sdk';
import { parseSvgDocument } from './svg-document.js';
import { parseVectorFloorplan } from './floorplan.js';

const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>';

/* A Trusted Types factory as Chrome has it: one policy per name, and a parser that takes only
 * what a policy made (a string is a TypeError, as in Chromium 153 with the page's header). */
class FakeTrustedHtml {
    constructor(readonly value: string) {}
    toString() {
        return this.value;
    }
}
/* a parser that records what it was given, and, as Chrome does under the page's header, takes
 * nothing but what a policy made */
function recordingParser(strict: boolean): unknown[] {
    const parsed: unknown[] = [];
    class Recording extends DOMParser {
        override parseFromString(input: unknown, type: DOMParserSupportedType): Document {
            parsed.push(input);
            if (strict && !(input instanceof FakeTrustedHtml))
                throw new TypeError("This document requires 'TrustedHTML' assignment");
            return super.parseFromString(String(input), type);
        }
    }
    vi.stubGlobal('DOMParser', Recording);
    return parsed;
}
const strictParser = () => recordingParser(true);

function installTrustedTypes(allowed: string[]) {
    const made: string[] = [];
    Object.defineProperty(window, 'trustedTypes', {
        configurable: true,
        value: {
            createPolicy: (name: string, rules: { createHTML(s: string): string }) => {
                if (!allowed.includes(name) || made.includes(name))
                    throw new TypeError(`Policy "${name}" disallowed`);
                made.push(name);
                return { createHTML: (s: string) => new FakeTrustedHtml(rules.createHTML(s)) };
            },
        },
    });
    return { made, parsed: strictParser() };
}

afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(window, 'trustedTypes');
});

describe('parseSvgDocument', () => {
    it('CSP-03: parses a TrustedHTML from one policy, the one the header names, made once', () => {
        const { made, parsed } = installTrustedTypes([SVG_TRUSTED_TYPES_POLICY]);
        expect(parseSvgDocument(svg).querySelectorAll('rect')).toHaveLength(1);
        parseSvgDocument(svg);
        expect(made).toEqual([SVG_TRUSTED_TYPES_POLICY]);
        expect(parsed).toHaveLength(2);
        expect(parsed.every(p => p instanceof FakeTrustedHtml)).toBe(true);
    });

    it('CSP-03: the whole floor plan parser draws under a browser that enforces the policy', () => {
        installTrustedTypes([SVG_TRUSTED_TYPES_POLICY]);
        expect(parseVectorFloorplan(svg)?.shapes).toHaveLength(1);
    });

    it.each([
        'doom-freedoom/maps/freedoom1.e1m1.svg',
        'zelda-demo/ship-of-harkinian/maps/water_temple-demo.svg',
        'zelda-demo/2ship2harkinian/maps/woodfall_temple-demo.svg',
    ])("CSP-02: the demo's floor plan %s draws vector shapes under the policy", file => {
        installTrustedTypes([SVG_TRUSTED_TYPES_POLICY]);
        const text = fs.readFileSync(path.join(process.cwd(), 'tools/fixtures', file), 'utf8');
        expect(parseVectorFloorplan(text)?.shapes.length).toBeGreaterThan(0);
    });

    it('CSP-03: the policy refuses an SVG with script, a handler or a foreignObject', () => {
        const { parsed } = installTrustedTypes([SVG_TRUSTED_TYPES_POLICY]);
        for (const bad of ['<script/>', '<rect onclick="x()"/>', '<foreignObject/>'])
            expect(() =>
                parseSvgDocument(`<svg xmlns="http://www.w3.org/2000/svg">${bad}</svg>`),
            ).toThrow();
        expect(parsed).toEqual([]);
    });

    it('CSP-03: parses the plain string where the browser has no trustedTypes', () => {
        expect('trustedTypes' in window).toBe(false);
        const parsed = recordingParser(false);
        expect(parseSvgDocument(svg).querySelectorAll('rect')).toHaveLength(1);
        expect(parsed).toEqual([svg]);
        expect(() => parseSvgDocument('<svg><script/></svg>')).toThrow();
    });
});
