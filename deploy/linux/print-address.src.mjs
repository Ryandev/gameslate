/*
 * Prints the phone's address and a QR code for it, from what `mabel status` printed on
 * stdin (docs/specs/linux-install.md, LINUXINSTALL-12). The address is the daemon's own "If that
 * doesn't open" link, which carries the PC's IP address: Android doesn't resolve `.local`
 * names (docs/specs/pairing.md, PAIRING-36). The QR is Settings' own encoder
 * (packages/web/src/qr.ts), so no dependency is added.
 *
 * This is the source: deploy/linux/print-address.mjs is its bundle (tools/build-print-address.mjs),
 * committed because install.sh runs it only after checking it equals the tag's copy.
 */
import { encodeQrMatrix } from '../../packages/web/src/qr.ts';

/* a QR's blank border, in modules (ISO/IEC 18004 asks for 4) */
const QUIET_MODULES = 4;
const ESC = String.fromCharCode(27);

/** The home-network link in `status`'s text, or null: http, an IPv4 address and a port only. */
export function addressIn(statusText) {
    const found = /If that doesn't open: (http:\/\/\d{1,3}(?:\.\d{1,3}){3}:\d{1,5}\/)/.exec(
        statusText,
    );
    return found?.[1] ?? null;
}

/** The QR as terminal lines: two rows of modules to a line, drawn with half blocks in black and
 * white colours, so it scans on a dark or a light terminal. */
export function qrLines(text) {
    const matrix = encodeQrMatrix(text);
    const side = matrix.length + 2 * QUIET_MODULES;
    const dark = (x, y) => matrix[y - QUIET_MODULES]?.[x - QUIET_MODULES] === true;
    const lines = [];
    for (let y = 0; y < side; y += 2) {
        let line = '';
        for (let x = 0; x < side; x++)
            line += `${ESC}[${dark(x, y) ? 30 : 37};${dark(x, y + 1) ? 40 : 47}m\u2580`;
        lines.push(`${line}${ESC}[0m`);
    }
    return lines;
}

async function readStdin() {
    let text = '';
    for await (const chunk of process.stdin) text += chunk;
    return text;
}

const say = line => process.stdout.write(`${line}\n`);
const statusText = await readStdin();
const address = addressIn(statusText);
if (address === null) {
    /* `status` says the switch is off in these words (packages/daemon/src/cli/commands.ts) */
    const off = /Other devices on the network can't connect/.test(statusText);
    say(
        off
            ? 'Other devices can\'t connect to Mabel yet, so there is no QR code. To let your phone in, open Settings → Share with another device on this PC and turn on "Let other devices on this network connect", then run `~/.local/bin/mabel status`.'
            : "Mabel found no home-network address for this PC, so there is no QR code. Run `~/.local/bin/mabel status` once you're on your home network.",
    );
} else {
    say('Scan this with your phone, or type the address in its browser:');
    say('');
    for (const line of qrLines(address)) say(`  ${line}`);
    say('');
    say(`  ${address}`);
}
