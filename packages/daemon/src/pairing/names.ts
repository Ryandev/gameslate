/*
 * A paired device's name in the Devices list (PAIRING-13): the core's summary of its browser,
 * "iPad · Safari", from a fixed list of words. The `User-Agent` is the device's own, so nothing
 * of it is shown as sent: anything the list doesn't know reads "Device" (pairing.md, "A device
 * being paired is not trusted yet").
 */

/* first match wins: an iPad that reports itself as a Mac reads "Mac" here; `deviceName`'s touch
 * word makes it an iPad */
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

/** "iPad · Safari", "Android · Chrome", "Windows", or "Device". An iPad that reports itself as a
 * Mac reads "iPad" when the device says it has a touch screen (PAIRING-121): `touch` only picks
 * between these fixed words. */
export function deviceName(userAgent: string | undefined, touch?: boolean): string {
    if (userAgent === undefined) return 'Device';
    const found = pick(SYSTEMS, userAgent);
    const system = found === 'Mac' && touch === true ? 'iPad' : found;
    const browser = pick(BROWSERS, userAgent);
    if (system === undefined) return browser ?? 'Device';
    return browser === undefined ? system : `${system} · ${browser}`;
}
