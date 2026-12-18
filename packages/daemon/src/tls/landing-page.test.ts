// @vitest-environment jsdom
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LANDING_CSP, PROBE_EVERY_MS, landingPage } from './landing-page.js';

/*
 * The landing page as a device runs it (PAIRING-04, 31..34): the served HTML's body is put in
 * the test's document and its script run as the browser would, with the device's user agent and
 * touch points. The probe image (PAIRING-33) is a stand-in the test loads or fails on cue.
 */

const AUTHORITY = 'GameSlate on chimeraos 2026-12-18';
const HOST = 'chimeraos.local:4310';

const UA = {
    ipadAsMac:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Safari/605.1.15',
    iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
    ipadOld:
        'Mozilla/5.0 (iPad; CPU OS 12_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/12.1 Mobile/15E148 Safari/604.1',
    android:
        'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
    windows:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
} as const;

/** The probe images the page made, to load or fail. */
let probes: FakeImage[] = [];
class FakeImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    src = '';
    constructor() {
        probes.push(this);
    }
}

function scriptOf(html: string): string {
    const found = /<script>([\s\S]*)<\/script>/.exec(html)?.[1];
    if (found === undefined) throw new Error('the page has no script');
    return found;
}

const ADDRESS_HOST = '192.168.1.250:4310';

/** Opens the page as a device with this user agent and touch screen would; `byAddress`, as
 * opened at the PC's address (PAIRING-36). */
function openAs(userAgent: string, maxTouchPoints: number, byAddress = false): void {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent);
    Object.defineProperty(navigator, 'maxTouchPoints', {
        value: maxTouchPoints,
        configurable: true,
    });
    vi.stubGlobal('Image', FakeImage);
    probes = [];
    const html = landingPage(
        byAddress
            ? {
                  authorityName: AUTHORITY,
                  host: ADDRESS_HOST,
                  hostname: '192.168.1.250',
                  namedHost: HOST,
              }
            : {
                  authorityName: AUTHORITY,
                  host: HOST,
                  hostname: 'chimeraos.local',
                  namedHost: null,
              },
    );
    const page = new DOMParser().parseFromString(html, 'text/html');
    document.body.innerHTML = page.body.innerHTML;
    for (const attr of Array.from(page.body.attributes))
        document.body.setAttribute(attr.name, attr.value);
    /* run as the page's own script: in the document's global scope, as a browser would */
    vm.runInThisContext(scriptOf(html));
}

/** What a device shows: the text of every part not hidden. */
function shown(): string {
    const hidden = Array.from(document.querySelectorAll<HTMLElement>('[data-for]')).filter(
        el => el.hidden,
    );
    for (const el of hidden) el.remove();
    return document.body.textContent ?? '';
}

const visibleKinds = () =>
    Array.from(document.querySelectorAll<HTMLElement>('[data-for]'))
        .filter(el => !el.hidden)
        .map(el => el.getAttribute('data-for'));

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
});

describe('the landing page', () => {
    it.each([
        ['an iPad that reports itself as a Mac', UA.ipadAsMac, 5, 'apple'],
        ['an iPhone', UA.iphone, 5, 'apple'],
        ['an iPad that says so', UA.ipadOld, 5, 'apple'],
        ['Android', UA.android, 5, 'android computer'],
        ['a Mac (no touch screen)', UA.ipadAsMac, 0, 'android computer'],
        ['a Windows computer', UA.windows, 0, 'android computer'],
    ])('PAIRING-34: on %s shows the steps for it', (_, ua, touch, kind) => {
        openAs(ua, touch);
        expect(visibleKinds()).toEqual([kind]);
    });

    it('PAIRING-31: on an iPhone or iPad, the certificate is required, in four numbered steps', () => {
        openAs(UA.ipadAsMac, 5);
        const steps = Array.from(document.querySelectorAll('[data-for="apple"] ol > li')).map(
            li => li.textContent,
        );
        expect(steps).toEqual([
            `Tap Download GameSlate's certificate. When Safari asks to allow a configuration profile download, tap Allow, then Close.`,
            `Open Settings and tap Profile Downloaded, near the top. Check it is "${AUTHORITY}" and that Contains lists only a certificate; if it lists anything else, tap Cancel. Tap Install, enter your passcode, tap Install again, then Done.`,
            `Go to Settings → General → About → Certificate Trust Settings and turn on "${AUTHORITY}", then tap Continue.`,
            'Come back here. The page goes on by itself, or tap "Continue to the secure app".',
        ]);
        const text = shown();
        expect(text).toContain("If Safari warns about the certificate, step 3 isn't done yet.");
        expect(text).not.toMatch(/Proceed to|unsafe/);
    });

    it('PAIRING-32: on Android or a computer, leads with Continue, says what the warning is, and offers the certificate', () => {
        openAs(UA.android, 5);
        const section = document.querySelector('[data-for="android computer"]');
        expect(section?.firstElementChild?.textContent).toBe('Continue to the secure app');
        const text = shown();
        expect(text).toContain(
            'In Chrome: "Your connection is not private", then Advanced, then "Proceed to chimeraos.local (unsafe)".',
        );
        expect(text).toContain('Stop the warning coming back');
        for (const system of ['Android:', 'Windows:', 'macOS:', 'Firefox'])
            expect(text).toContain(system);
        expect(text).not.toContain('Profile Downloaded');
    });

    it('PAIRING-04: is titled "Set up this device", says why, and continues to the https link', () => {
        openAs(UA.windows, 0);
        expect(document.querySelector('h1')?.textContent).toBe('Set up this device');
        expect(shown()).toContain(
            "other devices on your Wi-Fi can't read what it sends or install plugins on your PC.",
        );
        const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('a.continue'));
        expect(links.length).toBeGreaterThan(0);
        for (const link of links) expect(link.getAttribute('href')).toBe(`https://${HOST}/`);
    });

    it('PAIRING-30: offers the certificate at its download address', () => {
        openAs(UA.iphone, 5);
        const downloads = Array.from(document.querySelectorAll('a.download')).map(a =>
            a.getAttribute('href'),
        );
        expect(downloads.length).toBeGreaterThan(0);
        expect(new Set(downloads)).toEqual(new Set(['/gameslate.crt']));
    });

    it('PAIRING-34: "Not this device?" switches the steps', () => {
        openAs(UA.iphone, 5);
        expect(document.querySelector('.pick')?.textContent).toBe(
            'Not this device? Show the steps for: iPhone or iPad · Android · Computer',
        );
        document.querySelector<HTMLButtonElement>('[data-pick="computer"]')?.click();
        expect(visibleKinds()).toEqual(['android computer']);
        document.querySelector<HTMLButtonElement>('[data-pick="apple"]')?.click();
        expect(visibleKinds()).toEqual(['apple']);
    });

    it('PAIRING-33: waits while the https address fails, tries again every 2 seconds, and goes on once it loads', async () => {
        vi.useFakeTimers();
        openAs(UA.ipadAsMac, 5);
        expect(document.body.textContent).toContain(
            'If nothing happens after "visit this website", come back here: this page goes on as soon as the secure address works.',
        );
        expect(probes).toHaveLength(1);
        expect(probes[0]?.src).toBe(`https://${HOST}/tls-probe.png?try=1`);
        probes[0]?.onerror?.();
        await vi.advanceTimersByTimeAsync(PROBE_EVERY_MS - 1);
        expect(probes).toHaveLength(1);
        expect(document.body.getAttribute('data-state')).toBe('waiting');
        await vi.advanceTimersByTimeAsync(1);
        expect(probes).toHaveLength(2);
        expect(probes[1]?.src).toBe(`https://${HOST}/tls-probe.png?try=2`);
        /* jsdom can't go to another origin (it logs "not implemented"); the page marks that it went */
        probes[1]?.onload?.();
        expect(document.body.getAttribute('data-state')).toBe(`continuing to https://${HOST}/`);
        expect(PROBE_EVERY_MS).toBe(2000);
    });

    it('PAIRING-04: its script and style are the ones its own policy allows', () => {
        const html = landingPage({
            authorityName: AUTHORITY,
            host: HOST,
            hostname: 'chimeraos.local',
            namedHost: null,
        });
        const hash = (text: string) =>
            `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
        expect(LANDING_CSP).toContain(`script-src ${hash(scriptOf(html))}`);
        const style = /<style>([\s\S]*)<\/style>/.exec(html)?.[1] ?? '';
        expect(LANDING_CSP).toContain(`style-src ${hash(style)}`);
    });

    it('PAIRING-36: opened by address on an iPhone or iPad, sends it to the name instead of the steps', () => {
        openAs(UA.ipadAsMac, 5, true);
        const text = shown();
        expect(text).toContain(
            `On iPhone and iPad, GameSlate works only by its name: open http://${HOST}/`,
        );
        expect(document.querySelector('[data-for="apple"] a.continue')?.getAttribute('href')).toBe(
            `http://${HOST}/`,
        );
        expect(text).not.toContain('Profile Downloaded');
    });

    it('PAIRING-36: opened by address elsewhere, continues to the address, and says the warning names it', () => {
        openAs(UA.android, 5, true);
        const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('a.continue'))
            .filter(a => !a.closest('[data-for="apple"]'))
            .map(a => a.getAttribute('href'));
        expect(links).toEqual([`https://${ADDRESS_HOST}/`]);
        expect(shown()).toContain('"Proceed to 192.168.1.250 (unsafe)"');
    });

    it("PAIRING-36: opened by address, each try asks the name's https first, then the address's", async () => {
        vi.useFakeTimers();
        openAs(UA.android, 5, true);
        expect(probes.map(p => p.src)).toEqual([`https://${HOST}/tls-probe.png?try=1`]);
        probes[0]?.onerror?.();
        expect(probes.map(p => p.src)).toEqual([
            `https://${HOST}/tls-probe.png?try=1`,
            `https://${ADDRESS_HOST}/tls-probe.png?try=1`,
        ]);
        probes[1]?.onerror?.();
        await vi.advanceTimersByTimeAsync(PROBE_EVERY_MS);
        expect(probes[2]?.src).toBe(`https://${HOST}/tls-probe.png?try=2`);
        /* the name loads: it goes there, not to the address */
        probes[2]?.onload?.();
        expect(document.body.getAttribute('data-state')).toBe(`continuing to https://${HOST}/`);
    });

    it('PAIRING-36: opened by address on an iPhone or iPad, tries only the name', async () => {
        vi.useFakeTimers();
        openAs(UA.ipadAsMac, 5, true);
        probes[0]?.onerror?.();
        await vi.advanceTimersByTimeAsync(PROBE_EVERY_MS);
        expect(probes.map(p => p.src)).toEqual([
            `https://${HOST}/tls-probe.png?try=1`,
            `https://${HOST}/tls-probe.png?try=2`,
        ]);
    });

    it("PAIRING-36: opened by address where the name doesn't resolve, goes on to the address once it loads", () => {
        openAs(UA.android, 5, true);
        probes[0]?.onerror?.();
        probes[1]?.onload?.();
        expect(document.body.getAttribute('data-state')).toBe(
            `continuing to https://${ADDRESS_HOST}/`,
        );
    });
});
