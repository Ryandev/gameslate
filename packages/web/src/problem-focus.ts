/** REPORTS-25: the problem a stopped line's Details opened Settings → About at (null: About's
 * Problems, the PC's log holding no id for it), numbered so a second tap brings it back. Its own
 * module: the report's modules import it, and must reach nothing of the app's state
 * (pack-error-not-in-report.test.ts). */
export interface ProblemFocus {
    problemId: number | null;
    seq: number;
}
