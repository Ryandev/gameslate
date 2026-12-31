/** What the unpaired page recommends when this device can open Mabel at the PC's .local name
 * (PAIRING-100): opening it there first, or staying and pairing here. */
export function NameOffer(props: {
    name: string;
    /** a code is on its way to the PC: the page can't be left (PAIRING-101) */
    sending: boolean;
    onOpen: () => void;
    onStay: () => void;
}) {
    return (
        <section className="name-offer" aria-label="Open at your PC’s name">
            <p>Pair at your PC’s name instead. It keeps working if the PC’s address changes.</p>
            <button
                type="button"
                className="tool-btn unpaired-go"
                disabled={props.sending}
                onClick={props.onOpen}
            >
                Open {props.name}
            </button>
            <button type="button" className="tool-btn name-offer-stay" onClick={props.onStay}>
                Stay here and pair
            </button>
        </section>
    );
}
