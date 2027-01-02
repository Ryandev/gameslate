/*
 * Puts github.com on a throwaway Windows machine in place of the real one, and takes it away again
 * (docs/specs/windows.md, WINDOWS-30): an address on the loopback interface, a line in the hosts
 * file, a certificate made here, and the server of windows-path-github.mjs.
 */
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GITHUB_HERE, LATEST_FILE, requestsIn } from './windows-path-github.mjs';
import { waitFor } from './windows-path-mabel.mjs';

const TOOLS = path.dirname(fileURLToPath(import.meta.url));
const OPENSSL = 'C:\\Program Files\\Git\\usr\\bin\\openssl.exe';
const INTERFACE = 'Loopback Pseudo-Interface 1';
const START_MS = 60_000;

const netsh = (verb, ...rest) =>
    execFileSync('netsh.exe', [
        'interface',
        'ipv4',
        verb,
        'address',
        INTERFACE,
        GITHUB_HERE,
        ...rest,
    ]);

/** An authority and its certificate for github.com, good for two days, in a folder of their own. */
export function makeCertificates(folder, openssl = OPENSSL) {
    fs.mkdirSync(folder, { recursive: true });
    const at = name => path.join(folder, name);
    const ask = args => execFileSync(openssl, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    const newKey = ['req', '-newkey', 'rsa:2048', '-nodes', '-config', at('request.cnf')];
    fs.writeFileSync(
        at('request.cnf'),
        '[req]\ndistinguished_name=name\nprompt=no\n[name]\nCN=Mabel path check, not a real authority\n' +
            '[authority]\nbasicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign\n' +
            '[site]\nsubjectAltName=DNS:github.com\n',
    );
    ask([
        ...newKey,
        '-x509',
        '-extensions',
        'authority',
        '-days',
        '2',
        '-keyout',
        at('authority.key'),
        '-out',
        at('authority.pem'),
    ]);
    ask([
        ...newKey,
        '-subj',
        '/CN=github.com',
        '-keyout',
        at('github.key'),
        '-out',
        at('github.csr'),
    ]);
    ask([
        'x509',
        '-req',
        '-in',
        at('github.csr'),
        '-CA',
        at('authority.pem'),
        '-CAkey',
        at('authority.key'),
        '-CAcreateserial',
        '-days',
        '2',
        '-extfile',
        at('request.cnf'),
        '-extensions',
        'site',
        '-out',
        at('github.pem'),
    ]);
    return at('authority.pem');
}

/** Starts it; `requests` reads what was asked so far, `release` names the newest Mabel. */
export async function githubHere(folder) {
    const releases = path.join(folder, 'releases');
    const certificates = path.join(folder, 'certificates');
    const log = path.join(folder, 'requests.log');
    const hosts = path.join(process.env.SystemRoot, 'System32', 'drivers', 'etc', 'hosts');
    const hostsBefore = fs.readFileSync(hosts);
    fs.mkdirSync(releases, { recursive: true });
    const authority = makeCertificates(certificates);
    netsh('add', '255.255.255.255');
    const server = spawn(
        process.execPath,
        [path.join(TOOLS, 'windows-path-github.mjs'), releases, certificates, log],
        { stdio: ['ignore', 'inherit', 'inherit'] },
    );
    await waitFor('the release server to listen', () => fs.existsSync(log), START_MS);
    fs.appendFileSync(hosts, `\r\n${GITHUB_HERE} github.com\r\n`);
    return {
        releases,
        authority,
        requests: () => requestsIn(fs.readFileSync(log, 'utf8')),
        /* with each answer, for whoever reads a failed run */
        lastNotes: count => fs.readFileSync(log, 'utf8').trim().split('\n').slice(-count),
        release: version => fs.writeFileSync(path.join(releases, LATEST_FILE), version),
        stop: () => {
            server.kill();
            fs.writeFileSync(hosts, hostsBefore);
            netsh('delete');
            fs.rmSync(certificates, { recursive: true, force: true });
        },
    };
}
