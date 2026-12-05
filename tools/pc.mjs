#!/usr/bin/env node
/**
 * `yarn pc <command>` — Local Closed-Loop PC Feedback CLI for GameSlate.
 *
 * Commands:
 *   yarn pc status
 *   yarn pc launch <perfect-dark|soh|2ship|ts2> [--stage <n>] [--uinput] [--observe] [--overlay] [--force]
 *   yarn pc act <step1> [step2 ...] [--observe] [--overlay]
 *   yarn pc observe [--overlay]
 *   yarn pc capture-fixture <label>
 *   yarn pc quit
 *
 * Action step syntax:
 *   pad:<a|b|x|y|start|back|lb|rb|l3|r3|dpad_up|dpad_down|dpad_left|dpad_right>[:ms]
 *   stick:<left|right>:<x>,<y>[:ms]    (e.g. stick:left:0,1:1500 walks forward 1.5s)
 *   trig:<lt|rt>[:ms]
 *   chord:<btn1+btn2>[:ms]             (e.g. chord:lt+a:300)
 *   key:<X11Key> | hold_key:<X11Key>:<ms> | mouse_rel:<dx>,<dy>
 *   wait:<ms>
 */

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { requireLocalEnv, sshTargetHost } from './local-env.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PLUGINS_DIR = path.join(ROOT, 'dist/plugins');
const HARNESS_OUT_DIR = path.join(ROOT, '.harness');
const TRAIL_FILE = path.join(HARNESS_OUT_DIR, 'trail.json');
const REMOTE_AGENT_LOCAL = path.join(ROOT, 'tools/harness/remote-agent.py');
const HOST = requireLocalEnv(
    'GAMESLATE_PC',
    'the gaming PC as an ssh target, e.g. gamer@gaming-pc.local',
);
const HOST_IP = sshTargetHost(HOST);
const DAEMON_PORT = Number(process.env.GAMESLATE_PORT ?? 4310);

fs.mkdirSync(HARNESS_OUT_DIR, { recursive: true });

function sshRun(remoteCmd) {
    const res = spawnSync(
        'ssh',
        ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=6', HOST, remoteCmd],
        {
            encoding: 'utf8',
        },
    );
    if (res.status !== 0 && !res.stdout?.trim()) {
        throw new Error(`SSH command failed (${res.status}): ${res.stderr}`);
    }
    return res.stdout.trim();
}

function ensureRemoteAgentSynced() {
    spawnSync('ssh', ['-o', 'ConnectTimeout=5', HOST, 'mkdir -p ~/.local/share/gameslate'], {
        stdio: 'inherit',
    });
    execFileSync('scp', [
        '-q',
        REMOTE_AGENT_LOCAL,
        `${HOST}:~/.local/share/gameslate/harness-agent.py`,
    ]);
    sshRun('chmod +x ~/.local/share/gameslate/harness-agent.py');
}

function getRemotePairingToken() {
    const raw = sshRun('cat ~/.config/gameslate/config.json');
    return JSON.parse(raw).pairingToken;
}

async function fetchLiveWsSnapshot(token) {
    return await new Promise(resolve => {
        const ws = new WebSocket(`ws://${HOST_IP}:${DAEMON_PORT}/ws`);
        let hello = null;
        let full = null;
        const timer = setTimeout(() => {
            try {
                ws.close();
            } catch {
                /* Already closed. */
            }
            resolve({ hello, full });
        }, 1500);

        ws.on('open', () => {
            ws.send(JSON.stringify({ type: 'auth', token }));
        });
        ws.on('message', d => {
            try {
                const msg = JSON.parse(d.toString());
                if (msg.type === 'hello') {
                    hello = msg;
                    if (!msg.activeGameId) {
                        clearTimeout(timer);
                        ws.close();
                        resolve({ hello, full: null });
                    }
                } else if (msg.type === 'state:full') {
                    full = msg;
                    clearTimeout(timer);
                    ws.close();
                    resolve({ hello, full });
                }
            } catch {
                /* A frame that isn't JSON: wait for the next one. */
            }
        });
        ws.on('error', () => {
            clearTimeout(timer);
            resolve({ hello: null, full: null });
        });
    });
}

function renderMapOverlayComposite(framePath, outPath, gameId, state, trail) {
    /* the registry data of the built plugin that carries the game (yarn build) */
    const registryDir = fs.existsSync(PLUGINS_DIR)
        ? fs
              .readdirSync(PLUGINS_DIR)
              .map(id => path.join(PLUGINS_DIR, id, 'registry'))
              .find(dir => fs.existsSync(path.join(dir, 'games', gameId, 'manifest.json')))
        : undefined;
    if (!registryDir) return null;
    const manifestPath = path.join(registryDir, 'games', gameId, 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const loc = manifest.locations?.[state.locationId];
    if (!loc?.map || !state.position) return null;

    // Choose room-first layer
    let layer = loc.map.layers[0];
    if (state.position.roomId !== undefined) {
        const rm = loc.map.layers.filter(l => l.rooms.includes(state.position.roomId));
        if (rm.length === 1) layer = rm[0];
        else if (rm.length > 1) {
            const ym = rm.filter(
                l =>
                    !l.yRange ||
                    (state.position.y >= l.yRange[0] && state.position.y <= l.yRange[1]),
            );
            if (ym.length > 0) layer = ym[0];
        }
    }
    const svgPath = path.join(registryDir, layer.svg);
    if (!fs.existsSync(svgPath)) return null;

    const py = `
import json, math, sys
from PIL import Image, ImageDraw
import xml.etree.ElementTree as ET

frame_path, svg_path, out_path = sys.argv[1], sys.argv[2], sys.argv[3]
layer = json.loads(sys.argv[4])
trail = json.loads(sys.argv[5])

map_img = Image.new("RGB", (1000, 950), (9, 13, 22))
draw = ImageDraw.Draw(map_img)
for g in range(50, 1000, 75): draw.line([(g, 0), (g, 950)], fill=(19, 28, 46), width=1)
for g in range(50, 950, 75): draw.line([(0, g), (1000, g)], fill=(19, 28, 46), width=1)

root = ET.parse(svg_path).getroot()
groups = [el for el in root if el.tag.endswith("g")]
for idx, grp in enumerate(groups[1:3]):
    fill = (14, 22, 36) if idx == 0 else (19, 38, 62)
    outline = (28, 42, 66) if idx == 0 else (56, 189, 248)
    for poly in grp:
        if poly.tag.endswith("polygon"):
            pts = [tuple(map(float, p.split(","))) for p in poly.attrib["points"].split()]
            if len(pts) >= 3: draw.polygon(pts, fill=fill, outline=outline)

a, b, tx, c, d, ty = layer["affine"]
def to_uv(pos):
    u = a * pos["x"] + b * pos["z"] + tx
    v = c * pos["x"] + d * pos["z"] + ty
    hdg = ((layer["headingSign"] * pos["headingDeg"] + layer["headingOffsetDeg"]) % 360 + 360) % 360
    return u, v, hdg

if len(trail) >= 2:
    draw.line([to_uv(p)[:2] for p in trail], fill=(251, 191, 36), width=5)
u0, v0, _ = to_uv(trail[0])
draw.ellipse((u0-6, v0-6, u0+6, v0+6), fill=(52, 211, 153), outline=(9, 13, 22), width=2)

uf, vf, hdg_deg = to_uv(trail[-1])
rad = math.radians(hdg_deg - 90)
tip = (uf + 20*math.cos(rad), vf + 20*math.sin(rad))
left = (uf + 13*math.cos(rad + 2.4), vf + 13*math.sin(rad + 2.4))
right = (uf + 13*math.cos(rad - 2.4), vf + 13*math.sin(rad - 2.4))
draw.ellipse((uf-22, vf-22, uf+22, vf+22), outline=(56, 189, 248), width=3)
draw.polygon([tip, left, right], fill=(56, 189, 248), outline=(9, 13, 22))

game_frame = Image.open(frame_path).resize((960, 540))
map_panel = map_img.resize((570, 540))
comp = Image.new("RGB", (1530, 540), (7, 11, 19))
comp.paste(game_frame, (0, 0))
comp.paste(map_panel, (960, 0))
comp.save(out_path, quality=90)
`;
    const r = spawnSync(
        'python3',
        ['-c', py, framePath, svgPath, outPath, JSON.stringify(layer), JSON.stringify(trail)],
        { encoding: 'utf8' },
    );
    return r.status === 0 ? outPath : null;
}

async function doObserve(withOverlay) {
    const frameRes = JSON.parse(sshRun('python3 ~/.local/share/gameslate/harness-agent.py frame'));
    let localFrame = null;
    if (frameRes.ok) {
        localFrame = path.join(HARNESS_OUT_DIR, 'latest.jpg');
        execFileSync('scp', ['-q', `${HOST}:${frameRes.framePath}`, localFrame]);
    }

    const token = getRemotePairingToken();
    const wsSnap = await fetchLiveWsSnapshot(token);

    let trail = [];
    if (fs.existsSync(TRAIL_FILE)) {
        try {
            trail = JSON.parse(fs.readFileSync(TRAIL_FILE, 'utf8'));
        } catch (e) {
            console.warn(`Ignoring unreadable ${TRAIL_FILE}: ${e.message}`);
        }
    }

    const pos = wsSnap.full?.state?.position ?? null;
    if (pos) {
        trail.push(pos);
        if (trail.length > 200) trail = trail.slice(-200);
        fs.writeFileSync(TRAIL_FILE, JSON.stringify(trail, null, 2));
    }

    let compositeFile = null;
    if (withOverlay && localFrame && wsSnap.full?.gameId && wsSnap.full?.state) {
        const outComp = path.join(HARNESS_OUT_DIR, 'latest_composite.jpg');
        compositeFile = renderMapOverlayComposite(
            localFrame,
            outComp,
            wsSnap.full.gameId,
            wsSnap.full.state,
            trail.length > 0 ? trail : pos ? [pos] : [],
        );
    }

    const summary = {
        frame: localFrame,
        composite: compositeFile,
        daemonActiveGameId: wsSnap.hello?.activeGameId ?? null,
        unsupportedBuild: wsSnap.hello?.unsupportedBuild ?? null,
        gameState: wsSnap.full?.state ?? null,
    };
    console.log(JSON.stringify(summary, null, 2));
}

async function main() {
    const rawArgs = process.argv.slice(2);
    const sub = rawArgs[0] ?? 'status';
    const hasFlag = f => rawArgs.includes(f);
    const withObserve = hasFlag('--observe') || hasFlag('--overlay');
    const withOverlay = hasFlag('--overlay');

    ensureRemoteAgentSynced();

    if (sub === 'status') {
        const daemonActive = sshRun('systemctl --user is-active gameslate.service || true');
        const harnessStatus = JSON.parse(
            sshRun('python3 ~/.local/share/gameslate/harness-agent.py status'),
        );
        console.log(
            JSON.stringify(
                { host: HOST, gameslateService: daemonActive, harness: harnessStatus },
                null,
                2,
            ),
        );
        return;
    }

    if (sub === 'launch') {
        const target = rawArgs[1];
        if (!target) {
            console.error(
                'Usage: yarn pc launch <perfect-dark|soh|2ship|ts2> [--stage <n>] [--uinput] [--observe] [--overlay]',
            );
            process.exit(2);
        }
        if (fs.existsSync(TRAIL_FILE)) fs.unlinkSync(TRAIL_FILE);
        const stageIdx = rawArgs.indexOf('--stage');
        const stageArg = stageIdx !== -1 ? `--stage ${Number(rawArgs[stageIdx + 1])}` : '';
        const forceArg = hasFlag('--force') ? '--force' : '';
        const uinputArg = hasFlag('--uinput') ? '--uinput' : '';
        const out = sshRun(
            `python3 ~/.local/share/gameslate/harness-agent.py start --preset ${target} ${stageArg} ${forceArg} ${uinputArg}`,
        );
        const parsed = JSON.parse(out);
        console.log(JSON.stringify(parsed, null, 2));
        if (!parsed.ok) process.exit(1);
        if (withObserve) {
            await new Promise(r => setTimeout(r, 2500));
            await doObserve(withOverlay);
        }
        return;
    }

    if (sub === 'act') {
        const steps = rawArgs.slice(1).filter(a => !a.startsWith('--'));
        if (steps.length === 0) {
            console.error('Usage: yarn pc act <step1> [step2 ...] [--observe] [--overlay]');
            process.exit(2);
        }
        const quoted = steps.map(s => `'${s.replace(/'/g, "'\\''")}'`).join(' ');
        const out = sshRun(`python3 ~/.local/share/gameslate/harness-agent.py act ${quoted}`);
        const parsed = JSON.parse(out);
        if (!parsed.ok) {
            console.error(JSON.stringify(parsed, null, 2));
            process.exit(1);
        }
        if (withObserve) {
            await doObserve(withOverlay);
        } else {
            console.log(JSON.stringify(parsed, null, 2));
        }
        return;
    }

    if (sub === 'observe') {
        await doObserve(withOverlay);
        return;
    }

    if (sub === 'capture-fixture') {
        const label = rawArgs[1] ?? `capture-${Date.now()}`;
        const token = getRemotePairingToken();
        const wsSnap = await fetchLiveWsSnapshot(token);
        if (!wsSnap.full) {
            console.error('No active game state available to capture.');
            process.exit(1);
        }
        const fixDir = path.join(ROOT, 'tests', 'fixtures', wsSnap.full.gameId);
        fs.mkdirSync(fixDir, { recursive: true });
        const outFile = path.join(fixDir, `${label}.golden.json`);
        fs.writeFileSync(outFile, JSON.stringify(wsSnap.full.state, null, 2) + '\n');
        console.log(`Saved sanitized golden fixture -> ${outFile}`);
        return;
    }

    if (sub === 'quit') {
        if (fs.existsSync(TRAIL_FILE)) fs.unlinkSync(TRAIL_FILE);
        const out = sshRun('python3 ~/.local/share/gameslate/harness-agent.py quit');
        console.log(JSON.stringify(JSON.parse(out), null, 2));
        return;
    }

    console.error(`Unknown subcommand: ${sub}`);
    process.exit(2);
}

main().catch(err => {
    console.error('PC harness error:', err.message ?? err);
    process.exit(1);
});
