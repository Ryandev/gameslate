/**
 * Says this page is older than the PC's GameSlate, when the daemon sent messages it can't take
 * (SHELL-20). It asks for a reload and never reloads: a page left open through a deploy keeps its
 * old app on purpose.
 */
export function StalePageBanner({ stale }: { stale: boolean }) {
    if (!stale) return null;
    return (
        <div className="unsupported-game" role="alert">
            This page doesn&rsquo;t understand the PC&rsquo;s GameSlate (updated?). Reload the page.
        </div>
    );
}
