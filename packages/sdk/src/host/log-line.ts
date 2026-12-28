/** characters of one line a plugin's text puts in the PC's log */
export const MAX_LOG_CHARS = 500;

/** A plugin's text as one line of the log: line breaks made spaces, cut at MAX_LOG_CHARS. */
export const logLine = (text: string): string =>
    text.replace(/[\r\n]+/g, ' ').slice(0, MAX_LOG_CHARS);
