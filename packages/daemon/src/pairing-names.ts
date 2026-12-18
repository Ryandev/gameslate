/*
 * A paired device's name in the Devices list (PAIRING-13): the core's summary of its browser,
 * "iPad · Safari", from a fixed list of words. The `User-Agent` is the device's own, so nothing
 * of it is shown as sent: anything the list doesn't know reads "Device" (pairing.md, "A device
 * being paired is not trusted yet").
 */

/* first match wins: an iPad that reports itself as a Mac can't be told apart here, and reads
 * "Mac" */
const SYSTEMS: readonly (readonly [RegExp, string])[] = [
    [/\biPhone\b/, 'iPhone'],
    [/\biPad\b/, 'iPad'],
    [/\bAndroid\b/, 'Android'],
    [/\bCrOS\b/, 'Chromebook'],
    [/\bWindows\b/, 'Windows'],
    [/\bMacintosh\b/, 'Mac'],
    [/\bLinux\b/, 'Linux'],
];

/* the order matters: Edge and Opera say Chrome, Chrome says Safari */
const BROWSERS: readonly (readonly [RegExp, string])[] = [
    [/\bEdg(e|A|iOS)?\//, 'Edge'],
    [/\b(OPR|Opera)\//, 'Opera'],
    [/\bSamsungBrowser\//, 'Samsung Internet'],
    [/\b(Firefox|FxiOS)\//, 'Firefox'],
    [/\b(Chrome|CriOS)\//, 'Chrome'],
    [/\bVersion\/[\d.]+.*\bSafari\//, 'Safari'],
];

const pick = (table: readonly (readonly [RegExp, string])[], text: string) =>
    table.find(([pattern]) => pattern.test(text))?.[1];

/** "iPad · Safari", "Android · Chrome", "Windows", or "Device". */
export function deviceName(userAgent: string | undefined): string {
    if (userAgent === undefined) return 'Device';
    const system = pick(SYSTEMS, userAgent);
    const browser = pick(BROWSERS, userAgent);
    if (system === undefined) return browser ?? 'Device';
    return browser === undefined ? system : `${system} · ${browser}`;
}
