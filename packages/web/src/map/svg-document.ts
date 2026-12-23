/*
 * The one place the web app turns a string into a document: a floor plan's SVG, parsed by
 * `DOMParser.parseFromString`, which Chrome and Android treat as a Trusted Types sink for every
 * type, XML included. The page's CSP names one policy (`trusted-types gameslate-svg`, CSP-01), made
 * here and used for nothing else, so a script that got into the page can't make a policy of its own.
 * Safari (the iPad) and jsdom have no `trustedTypes`: the string is parsed as it is.
 */
import { guard, SVG_TRUSTED_TYPES_POLICY } from '@gameslate/sdk';

/** What the policy and the parser's caller both refuse: script, foreignObject, event handlers. */
export const UNSAFE_SVG = /<script|<foreignObject|on[a-z]+\s*=|javascript:/i;

/* The slice of the Trusted Types API used here; this TypeScript's DOM library doesn't have it. */
interface TrustedHtmlValue {
    toString(): string;
}
interface TrustedPolicy {
    createHTML(input: string): TrustedHtmlValue;
}
interface TrustedPolicyFactory {
    createPolicy(name: string, rules: { createHTML(input: string): string }): TrustedPolicy;
}
declare global {
    interface Window {
        trustedTypes?: TrustedPolicyFactory;
    }
    interface DOMParser {
        parseFromString(string: TrustedHtmlValue, type: DOMParserSupportedType): Document;
    }
}

function refuse(input: string): string {
    guard(!UNSAFE_SVG.test(input), 'the SVG holds script, an event handler or a foreign object');
    return input;
}

/* made once per factory: a second `createPolicy` with the name is refused (no 'allow-duplicates') */
let made: { factory: TrustedPolicyFactory; policy: TrustedPolicy } | null = null;

function svgPolicy(factory: TrustedPolicyFactory): TrustedPolicy {
    if (made?.factory !== factory)
        made = {
            factory,
            policy: factory.createPolicy(SVG_TRUSTED_TYPES_POLICY, { createHTML: refuse }),
        };
    return made.policy;
}

/** The SVG text as a document. Throws on text the policy refuses; the caller says what it does then. */
export function parseSvgDocument(rawSvg: string): Document {
    const parser = new DOMParser();
    const factory = typeof window === 'undefined' ? undefined : window.trustedTypes;
    if (!factory) return parser.parseFromString(refuse(rawSvg), 'image/svg+xml');
    return parser.parseFromString(svgPolicy(factory).createHTML(rawSvg), 'image/svg+xml');
}
