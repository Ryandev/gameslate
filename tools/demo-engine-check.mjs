#!/usr/bin/env node
/**
 * Fails unless the engine job's folder is what the checkout pins: the same step the page job
 * takes (tools/demo-engine-copy.mjs), run into a throwaway folder. The engine job runs it, so a
 * build that drifts from engine.json's or the source files' pins fails there, with the build's
 * own log beside it (DEMO-45).
 *
 *   node tools/demo-engine-check.mjs <engine folder>   (the folder holding websockets-doom.wasm)
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { copyEngine } from './demo-engine-copy.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const jobDir = process.argv[2];
if (!jobDir) throw new Error('usage: demo-engine-check.mjs <engine folder>');
const to = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-engine-check-'));
try {
    copyEngine({ jobDir, engineSrc: path.join(ROOT, 'tools/demo-engine'), to });
    console.log('the engine job folder is what the checkout pins');
} finally {
    fs.rmSync(to, { recursive: true, force: true });
}
