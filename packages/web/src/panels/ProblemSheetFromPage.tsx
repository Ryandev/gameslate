import { ReportSheet, useProblems } from './ProblemReport.js';

/**
 * The Report a problem sheet Settings has, opened from the no-game page (SHELL-78): the PC's
 * recorded problems are read when it opens, and the sheet is drawn once they are known or could
 * not be read (an unread list is a report without problems, never a wait with nothing on screen).
 * Nothing leaves until a button in the sheet is tapped (REPORTS-02 to 04).
 */
export function ProblemSheetFromPage(props: { onClose: () => void }) {
    const problems = useProblems(false);
    if (problems.data === null && problems.error === null) return null;
    return (
        <ReportSheet data={problems.data} onClose={props.onClose} onSent={problems.markReported} />
    );
}
