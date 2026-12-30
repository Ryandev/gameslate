/** A label longer than this many letters may be cut with an ellipsis; a shorter one never is
 * (SETTINGS-485). */
export const SHORT_CRUMB_LETTERS = 10;

/** The steps from Settings to the page shown (SETTINGS-157): each but the last returns to its
 * place. There is no back button. */
export function SettingsBreadcrumbs(props: {
    steps: readonly { label: string; href: string; onGo: () => void; keeps?: boolean }[];
}) {
    const { steps } = props;
    /* a step that `keeps` its words is never the one cut: a longer one before it gives way */
    const longClass = (step: (typeof steps)[number]) =>
        step.keeps !== true && step.label.length > SHORT_CRUMB_LETTERS ? 'long' : undefined;
    return (
        <nav className="settings-crumbs" aria-label="Breadcrumbs">
            <ol>
                {steps.map((step, i) =>
                    i === steps.length - 1 ? (
                        <li key={step.href} aria-current="page" className={longClass(step)}>
                            <span className="settings-crumb-label">{step.label}</span>
                        </li>
                    ) : (
                        <li key={step.href} className={longClass(step)}>
                            <a
                                href={step.href}
                                onClick={e => {
                                    e.preventDefault();
                                    step.onGo();
                                }}
                            >
                                <span className="settings-crumb-label">{step.label}</span>
                            </a>
                        </li>
                    ),
                )}
            </ol>
        </nav>
    );
}
