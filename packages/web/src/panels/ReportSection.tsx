/* Settings → Report a problem (SETTINGS-570): the problems the PC recorded and the button that
 * reports them. It was a block of About's until #895. */
import type { ProblemFocus } from '../problem-focus.js';
import { ProblemsBlock, useProblems } from './ProblemReport.js';

export function ReportSection(props: {
    /** whether this is the PC's own page, which alone sees a plugin's own words (REPORTS-26) */
    onThePc: boolean;
    /** the problem a stopped line's Details opened this page at (REPORTS-25) */
    focus?: ProblemFocus | null;
}) {
    const problems = useProblems(props.onThePc, props.focus?.seq);
    return (
        <div className="settings-section about-section">
            <div className="settings-plate about-text">
                <ProblemsBlock {...problems} focus={props.focus ?? null} />
            </div>
        </div>
    );
}
