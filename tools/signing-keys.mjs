#!/usr/bin/env node
/*
 * The maintainer's update keys (docs/signing.md, docs/specs/updates.md UPDATES-01), on their own
 * machine only:
 *   root-key <file>        make the root key pair: the private key to <file> (outside the repo,
 *                          encrypted with a passphrase typed twice), the public key into
 *                          deploy/update-keys/root.json
 *   release-key <file>     make a release key pair: the private key to <file>, for the release
 *                          environment's secret; prints the public key
 *   statement --root <file> --release <public key|none> --serial <n> [--days <1-400>]
 *                          sign the release-key statement into deploy/update-keys/ (passphrase)
 *   public-key <file>      print a release key file's public key
 * The root key is made and used only at a terminal, so no script or agent can sign with it.
 * Private keys are never printed and never written over a file.
 */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import {
    keyId,
    notAfterDate,
    parseStatement,
    privateKeyFrom,
    publicKeyText,
    readRootKey,
    rootKeyFile,
    signFile,
    statementText,
    writePrivateKey,
} from './update-signing.mjs';

export const KEYS_DIR = 'deploy/update-keys';
const DEFAULT_DAYS = 180;
const MIN_PASSPHRASE_CHARS = 12;

const USAGE =
    'usage: signing-keys.mjs root-key <file> | release-key <file> | ' +
    'statement --root <file> --release <public key|none> --serial <n> [--days <1-400>] | ' +
    'public-key <file>';

/** `--name value` pairs; throws on anything else or a missing `required` one. */
export function flags(args, required, optional = []) {
    const out = {};
    for (let i = 0; i < args.length; i += 2) {
        const name = args[i]?.replace(/^--/, '');
        if (![...required, ...optional].includes(name) || args[i + 1] === undefined)
            throw new Error(USAGE);
        out[name] = args[i + 1];
    }
    for (const n of required) if (out[n] === undefined) throw new Error(`--${n} is needed`);
    return out;
}

const whole = (text, what) => {
    if (!/^\d+$/.test(text)) throw new Error(`${what} is a whole number`);
    return Number(text);
};

/**
 * Runs one command in `repoRoot`; returns the lines to print (public keys only). `io.passphrase`
 * asks at the terminal (null when there is none); `io.now` is the clock.
 */
export async function run(repoRoot, args, io) {
    const [command, ...rest] = args;
    const keysDir = path.join(repoRoot, KEYS_DIR);
    const rootFile = path.join(keysDir, 'root.json');
    const passphrase = async confirm => {
        if (!io.passphrase) throw new Error('the root key is used only at a terminal');
        const first = await io.passphrase('Root key passphrase: ');
        if (confirm) {
            if (first.length < MIN_PASSPHRASE_CHARS)
                throw new Error(`a passphrase has at least ${MIN_PASSPHRASE_CHARS} characters`);
            if ((await io.passphrase('Again: ')) !== first)
                throw new Error("the passphrases don't match");
        }
        return first;
    };
    switch (command) {
        case 'root-key': {
            if (rest.length !== 1) throw new Error(USAGE);
            /* a new root key strands every tester build that trusts the old one */
            if (readRootKey(fs.readFileSync(rootFile, 'utf8')) !== null)
                throw new Error(`${KEYS_DIR}/root.json already names a root key`);
            const secret = await passphrase(true);
            const { privateKey } = crypto.generateKeyPairSync('ed25519');
            writePrivateKey(repoRoot, rest[0], privateKey, secret);
            const pub = publicKeyText(privateKey);
            fs.writeFileSync(rootFile, rootKeyFile(pub));
            return [
                `root key written to ${rest[0]}: keep it on this machine, and back it up offline`,
                `public key ${pub} (id ${keyId(pub)}) written to ${KEYS_DIR}/root.json: commit it`,
            ];
        }
        case 'release-key': {
            if (rest.length !== 1) throw new Error(USAGE);
            const { privateKey } = crypto.generateKeyPairSync('ed25519');
            writePrivateKey(repoRoot, rest[0], privateKey);
            const pub = publicKeyText(privateKey);
            return [`release key written to ${rest[0]}`, `public key ${pub} (id ${keyId(pub)})`];
        }
        case 'statement': {
            const f = flags(rest, ['root', 'release', 'serial'], ['days']);
            const serial = whole(f.serial, '--serial');
            /* laptops refuse a serial at or below one they've seen (UPDATES-13): the tool
             * refuses it first, rather than publish a statement every laptop turns away */
            const last = lastSerial(keysDir);
            if (last !== null && serial <= last)
                throw new Error(
                    `--serial ${serial} isn't above the last statement's (${last}, in ${KEYS_DIR}/release-key.json)`,
                );
            const notAfter = notAfterDate(io.now(), whole(f.days ?? `${DEFAULT_DAYS}`, '--days'));
            const root = privateKeyFrom(fs.readFileSync(f.root, 'utf8'), await passphrase(false));
            if (readRootKey(fs.readFileSync(rootFile, 'utf8')) !== publicKeyText(root))
                throw new Error(`${f.root} isn't the root key in ${KEYS_DIR}/root.json`);
            const text = statementText(serial, f.release === 'none' ? null : f.release, notAfter);
            fs.writeFileSync(path.join(keysDir, 'release-key.json'), text);
            fs.writeFileSync(
                path.join(keysDir, 'release-key.json.sig'),
                signFile('statement', Buffer.from(text, 'utf8'), root),
            );
            return [
                `signed ${KEYS_DIR}/release-key.json (serial ${serial}, until ${notAfter}): commit it and its .sig`,
            ];
        }
        case 'public-key': {
            if (rest.length !== 1) throw new Error(USAGE);
            const pub = publicKeyText(privateKeyFrom(fs.readFileSync(rest[0], 'utf8')));
            return [`${pub} (id ${keyId(pub)})`];
        }
        default:
            throw new Error(USAGE);
    }
}

/* the serial of the statement already in the repo, or null before the first; one that can't be
 * read is refused, since the next serial can't be known without it */
function lastSerial(keysDir) {
    const file = path.join(keysDir, 'release-key.json');
    if (!fs.existsSync(file)) return null;
    return parseStatement(fs.readFileSync(file, 'utf8')).serial;
}

/* asks at the terminal without echoing what is typed: stty stops the terminal's echo, and
 * `terminal: false` stops readline echoing each key itself */
async function askHidden(prompt) {
    process.stderr.write(prompt);
    const rl = readline.createInterface({ input: process.stdin, terminal: false });
    spawnSync('stty', ['-echo'], { stdio: 'inherit' });
    try {
        return await rl.question('');
    } finally {
        spawnSync('stty', ['echo'], { stdio: 'inherit' });
        process.stderr.write('\n');
        rl.close();
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const atTerminal = process.stdin.isTTY === true && process.stderr.isTTY === true;
    try {
        const lines = await run(repoRoot, process.argv.slice(2), {
            passphrase: atTerminal ? askHidden : null,
            now: Date.now,
        });
        for (const line of lines) console.log(line);
    } catch (e) {
        console.error(e instanceof Error ? e.message : String(e));
        process.exit(1);
    }
}
