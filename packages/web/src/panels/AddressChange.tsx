import type { ReplacedFrom, PreviewToAdd } from '../hooks/usePlugins.js';

/** A web address as plain text: always left to right, apart from the words round it. One of
 * hundreds of characters scrolls in its own box, so it never moves what stands beside it. */
function Address({ url }: { url: string }) {
    return (
        <bdi dir="ltr" className="plugin-address">
            {url}
        </bdi>
    );
}

function CameFromLine({ from }: { from: ReplacedFrom }) {
    if (from === 'built-in') return <p className="plugin-job-note">It came with Mabel.</p>;
    if (from === 'unknown')
        return <p className="plugin-job-note">Mabel has no address for the one you have.</p>;
    return (
        <p className="plugin-job-note">
            It came from <Address url={from.url} />
        </p>
    );
}

/**
 * Where updates come from once the plugin is added and, when it takes the place of a copy from
 * elsewhere, where that one came from too (PLUGINS-104). It stands right over Install, in the core's words:
 * nothing the plugin says of itself comes between, however long its name or its lists are.
 */
export function UpdatesFrom({ preview }: { preview: PreviewToAdd }) {
    const isZip = preview.kind === 'zip';
    const zipNote = <p className="plugin-job-note">A plain zip: it gets no updates.</p>;
    if (preview.cameFrom === null)
        return isZip ? zipNote : <p className="plugin-job-note">Updates come from this address.</p>;
    return (
        <div className="plugin-address-change">
            <p className="plugin-address-title">This changes where the plugin comes from.</p>
            <CameFromLine from={preview.cameFrom} />
            <p className="plugin-job-note">
                {isZip ? 'This one comes from' : 'Updates will come from'}{' '}
                <Address url={preview.url} />
            </p>
            {isZip && zipNote}
        </div>
    );
}
