/*
 * A stand-in for a phone (docs/specs/windows.md, WINDOWS-29): a second device to Mabel, for it
 * comes over the network address and Mabel's own https name, trusts Mabel's certificate as a phone
 * that installed it does, and keeps the cookie it is given. It runs on the same machine, so it
 * says nothing of a home's Wi-Fi or Windows' firewall.
 */
import https from 'node:https';

const REQUEST_MS = 20_000;

function ask(target, { method, path, body, cookie }) {
    const headers = { Host: `${target.name}:${target.port}` };
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    return new Promise((resolve, reject) => {
        const request = https.request(
            {
                host: target.address,
                port: target.port,
                servername: target.name,
                ca: target.authority,
                method,
                path,
                headers,
                timeout: REQUEST_MS,
                agent: false,
            },
            answer => {
                let text = '';
                answer.setEncoding('utf8');
                answer.on('data', chunk => (text += chunk));
                answer.on('error', reject);
                answer.on('end', () =>
                    resolve({
                        status: answer.statusCode,
                        text,
                        cookie: answer.headers['set-cookie']?.[0]?.split(';')[0],
                    }),
                );
            },
        );
        request.on('timeout', () => request.destroy(new Error(`${path}: no answer`)));
        request.on('error', reject);
        request.end(body === undefined ? undefined : JSON.stringify(body));
    });
}

const spend = (target, code) =>
    ask(target, { method: 'POST', path: '/api/pairing/pair', body: { code, touch: true } });

/** Spends a pairing link's code as the phone's browser would: the cookie it is given. */
export const pairPhone = (target, link) =>
    pairWith(target, new URL(link).hash.replace(/^#pair=/, ''));

/** As a phone whose player types the eight digits the computer shows (PAIRING-75), once wrong first. */
export async function pairByDigits(target, shown) {
    if (!/^\d{4} \d{4}$/.test(shown)) throw new Error(`the digits shown are "${shown}"`);
    const digits = shown.replace(' ', '');
    const wrong = `${digits.slice(0, -1)}${(Number(digits.at(-1)) + 1) % 10}`;
    const refused = await spend(target, wrong);
    if (refused.status < 400 || refused.cookie)
        throw new Error(`a wrong digit was answered ${refused.status}`);
    return pairWith(target, digits);
}

async function pairWith(target, code) {
    const answer = await spend(target, code);
    if (answer.status !== 200 || !answer.cookie)
        throw new Error(`the phone was not paired: ${answer.status} ${answer.text}`);
    return answer.cookie;
}

/** Who Mabel says the phone is: `paired`, `unpaired` or `primary`. */
export async function whoIsPhone(target, cookie) {
    const answer = await ask(target, { method: 'GET', path: '/api/pairing', cookie });
    if (answer.status !== 200) throw new Error(`the phone was answered ${answer.status}`);
    return JSON.parse(answer.text).asker;
}

/** Whether the phone is given Mabel's own page. */
export async function phoneGetsPage(target, cookie) {
    const answer = await ask(target, { method: 'GET', path: '/', cookie });
    return answer.status === 200 && answer.text.includes('<div id="app"');
}
