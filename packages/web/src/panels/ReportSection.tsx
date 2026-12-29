/* Settings → Report a problem (SETTINGS-820, 821): the button and sheet, and the list of recorded
 * problems, moved here from About whole (REPORTS-01 to 06, 25, 26). It keeps About's wrapper
 * classes, which the block's styling hangs on. */
import type { ProblemFocus } from '../problem-focus.js';
import { ProblemsBlock, useProblems } from './ProblemReport.js';

export function ReportSection(props: {
    /** who is asking; only the PC's own page sees a plugin's own words (REPORTS-26) */
    view: { asker: string } | undefined;
    /** the problem a stopped line's Details opened this page at (REPORTS-25) */
    focus?: ProblemFocus | null;
}) {
    const problems = useProblems(props.view?.asker === 'pc', props.focus?.seq);
    return (
        <div className="settings-section about-section">
            <div className="settings-plate about-text">
                <ProblemsBlock {...problems} focus={props.focus ?? null} />
            </div>
        </div>
    );
}
