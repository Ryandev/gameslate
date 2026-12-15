/** A file name for a page: its path's words, lower-case, joined by dashes. */
export function pageSlug(url: string): string;
/** Whether a response is a bot check rather than the page. */
export function isChallenge(status: number, title: string): boolean;
/** The absolute links of `hrefs` matching `pattern`, first occurrence kept, fragments dropped. */
export function pickLinks(hrefs: string[], pattern: RegExp, base: string): string[];
/** Refuses an output folder outside a `private/` folder. */
export function checkOutDir(dir: string): void;
