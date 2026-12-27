import type { PluginsApi } from '../hooks/usePlugins.js';

/** What Plugins says before its lists: loading, a problem, nothing installed. */
export function SectionNotes({ data, error }: Pick<PluginsApi, 'data' | 'error'>) {
    return (
        <>
            {error && <p className="plugin-job-note is-error">{error}</p>}
            {!data && !error && <p className="plugin-job-note">Loading…</p>}
            {data?.plugins.length === 0 && <p className="plugin-job-note">No plugins installed.</p>}
            {data?.installError && <p className="plugin-job-note is-error">{data.installError}</p>}
            {data?.switchesProblem && (
                <p className="plugin-job-note is-error" role="alert">
                    {data.switchesProblem}
                </p>
            )}
            {data?.foldersError && <p className="plugin-job-note is-error">{data.foldersError}</p>}
        </>
    );
}
