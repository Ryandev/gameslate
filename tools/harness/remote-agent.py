#!/usr/bin/env python3
"""
GameSlate Remote Harness Agent (runs on ChimeraOS / Linux gaming host).

Provides a persistent, safety-interlocked headless Gamescope + virtual /dev/uinput
Xbox 360 controller + PipeWire frame grabber so an AI agent or developer can
interactively launch, play, pause, inspect, and quit games over SSH without
touching the TV or hijacking physical controllers.
"""

import argparse
import fcntl
import json
import os
import re
import signal
import socket
import struct
import subprocess
import sys
import threading
import time

XDG_RUNTIME_DIR = os.environ.get("XDG_RUNTIME_DIR") or f"/run/user/{os.getuid()}"
SOCK_PATH = os.path.join(XDG_RUNTIME_DIR, "gameslate-harness.sock")
LOG_PATH = os.path.join(XDG_RUNTIME_DIR, "gameslate-harness-gs.log")
FRAME_PATH = "/tmp/gs_harness_frame.jpg"
IDLE_TIMEOUT_SEC = 1800  # Auto-quit after 30m idle so systemd-inhibit never hangs overnight

# Linux x86_64 uinput ioctl & evdev constants (verified against <linux/uinput.h>)
UI_SET_EVBIT = 0x40045564
UI_SET_KEYBIT = 0x40045565
UI_SET_ABSBIT = 0x40045567
UI_DEV_SETUP = 0x405C5503
UI_ABS_SETUP = 0x401C5504
UI_DEV_CREATE = 0x5501
UI_DEV_DESTROY = 0x5502

EV_SYN = 0x00
EV_KEY = 0x01
EV_ABS = 0x03
SYN_REPORT = 0

BUTTON_CODES = {
    "a": 0x130,       # BTN_SOUTH
    "b": 0x131,       # BTN_EAST
    "x": 0x133,       # BTN_NORTH (Xbox X = 0x133 / West in kernel xpad table)
    "y": 0x134,       # BTN_WEST  (Xbox Y = 0x134)
    "lb": 0x136,      # BTN_TL
    "rb": 0x137,      # BTN_TR
    "back": 0x13A,    # BTN_SELECT
    "start": 0x13B,   # BTN_START
    "guide": 0x13C,   # BTN_MODE
    "l3": 0x13D,      # BTN_THUMBL
    "r3": 0x13E,      # BTN_THUMBR
}

ABS_AXES = {
    "lx": (0x00, -32768, 32767, 16, 128),  # ABS_X
    "ly": (0x01, -32768, 32767, 16, 128),  # ABS_Y (-32767 = forward/up)
    "lt": (0x02, 0, 255, 0, 0),            # ABS_Z
    "rx": (0x03, -32768, 32767, 16, 128),  # ABS_RX
    "ry": (0x04, -32768, 32767, 16, 128),  # ABS_RY
    "rt": (0x05, 0, 255, 0, 0),            # ABS_RZ
    "hatx": (0x10, -1, 1, 0, 0),           # ABS_HAT0X
    "haty": (0x11, -1, 1, 0, 0),           # ABS_HAT0Y
}


class VirtualXboxPad:
    """Pure-stdlib Linux /dev/uinput Microsoft X-Box 360 pad (0x045e:0x028e)."""

    def __init__(self) -> None:
        self.fd = os.open("/dev/uinput", os.O_WRONLY | os.O_NONBLOCK)
        fcntl.ioctl(self.fd, UI_SET_EVBIT, EV_KEY)
        fcntl.ioctl(self.fd, UI_SET_EVBIT, EV_ABS)

        for code in BUTTON_CODES.values():
            fcntl.ioctl(self.fd, UI_SET_KEYBIT, code)

        for code, minimum, maximum, fuzz, flat in ABS_AXES.values():
            fcntl.ioctl(self.fd, UI_SET_ABSBIT, code)
            # struct uinput_abs_setup: __u16 code; pad(2); struct input_absinfo (6 * __s32) = 28 bytes
            abs_setup = struct.pack("<Hxxiiiiii", code, 0, minimum, maximum, fuzz, flat, 0)
            fcntl.ioctl(self.fd, UI_ABS_SETUP, abs_setup)

        # struct uinput_setup: struct input_id (4 * __u16) + char name[80] + __u32 ff_effects_max = 92 bytes
        name = b"Microsoft X-Box 360 pad"
        dev_setup = struct.pack("<HHHH80sI", 0x03, 0x045E, 0x028E, 0x0110, name, 0)
        fcntl.ioctl(self.fd, UI_DEV_SETUP, dev_setup)
        fcntl.ioctl(self.fd, UI_DEV_CREATE)

    def emit(self, ev_type: int, code: int, value: int, syn: bool = True) -> None:
        now = time.time()
        sec = int(now)
        usec = int((now - sec) * 1_000_000)
        pkt = struct.pack("<qqHHi", sec, usec, ev_type, code, int(value))
        os.write(self.fd, pkt)
        if syn:
            syn_pkt = struct.pack("<qqHHi", sec, usec, EV_SYN, SYN_REPORT, 0)
            os.write(self.fd, syn_pkt)

    def reset_neutral(self) -> None:
        for code in BUTTON_CODES.values():
            self.emit(EV_KEY, code, 0, syn=False)
        for name, (code, _, _, _, _) in ABS_AXES.items():
            self.emit(EV_ABS, code, 0, syn=False)
        self.emit(EV_SYN, SYN_REPORT, 0, syn=False)

    def close(self) -> None:
        if self.fd is not None:
            try:
                self.reset_neutral()
                fcntl.ioctl(self.fd, UI_DEV_DESTROY)
            except Exception:
                pass
            try:
                os.close(self.fd)
            except Exception:
                pass
            self.fd = None


def check_safety_interlocks(force: bool = False) -> dict:
    bt_out = subprocess.run(
        ["bluetoothctl", "devices", "Connected"],
        capture_output=True,
        text=True,
    ).stdout
    bt_devs = [l.strip() for l in bt_out.splitlines() if l.strip().startswith("Device ")]

    js_devs = []
    if os.path.isdir("/dev/input"):
        js_devs = [f for f in os.listdir("/dev/input") if f.startswith("js")]

    ps_out = subprocess.run(["ps", "-eo", "pid,comm,args"], capture_output=True, text=True).stdout
    running_games = []
    for line in ps_out.splitlines():
        if any(
            g in line
            for g in (
                "pd.pal.x86_64",
                "pd.pal.x86_64.bin",
                "pd.x86_64",
                "soh.appimage",
                "soh.elf",
                "2ship",
                "2s2h.elf",
                "TimeSplitters2.exe",
                "launch-ts2.sh",
            )
        ) and "harness-agent.py" not in line:
            running_games.append(line.strip())

    safe = (len(bt_devs) == 0 and len(js_devs) == 0 and len(running_games) == 0) or force
    return {
        "safe": safe,
        "connectedBluetoothPads": bt_devs,
        "joystickDevices": js_devs,
        "runningGames": running_games,
    }


def resolve_preset(preset: str, stage: int | None):
    home = os.path.expanduser("~")
    gs_bin = os.path.join(home, ".local/bin/gameslate")
    if preset == "perfect-dark":
        cwd = os.path.join(home, "Games/PerfectDark")
        # Copy saves/config into /tmp/gs_pd_saves so headless runs never clobber real pd.ini / eeprom.bin!
        tmp_save = "/tmp/gs_pd_saves"
        os.makedirs(tmp_save, exist_ok=True)
        real_save = os.path.join(home, ".local/share/perfectdark")
        for fn in ("eeprom.bin", "pd.ini"):
            src = os.path.join(real_save, fn)
            dst = os.path.join(tmp_save, fn)
            if os.path.exists(src):
                with open(src, "rb") as rf, open(dst, "wb") as wf:
                    wf.write(rf.read())
        # Invoke ./pd.pal.x86_64 directly: on ChimeraOS this is the Steam-compatible GameSlate wrapper
        # (which execs `gameslate run -- ./pd.pal.x86_64.bin "$@"`), exercising the exact TV launch path!
        cmd = ["./pd.pal.x86_64", "--savedir", tmp_save, "--no-sound", "--skip-intro"]
        if stage is not None:
            cmd += ["--boot-stage", str(stage)]
        return cwd, cmd
    elif preset == "soh":
        import shutil
        cwd = os.path.join(home, "Games/ShipOfHarkinan")
        tmp_home = "/tmp/gs_soh_home"
        if os.path.exists(tmp_home):
            shutil.rmtree(tmp_home)
        os.makedirs(tmp_home, exist_ok=True)
        for sym in ("oot.o2r", "mods"):
            src = os.path.join(cwd, sym)
            if os.path.exists(src):
                os.symlink(src, os.path.join(tmp_home, sym))
        for cp in ("shipofharkinian.json", "imgui.ini"):
            src = os.path.join(cwd, cp)
            if os.path.exists(src):
                shutil.copy2(src, os.path.join(tmp_home, cp))
        src_save = os.path.join(cwd, "Save")
        if os.path.isdir(src_save):
            shutil.copytree(src_save, os.path.join(tmp_home, "Save"))
        cmd = ["env", f"SHIP_HOME={tmp_home}", "./soh.appimage"]
        return cwd, cmd
    elif preset == "2ship":
        import shutil
        cwd = os.path.join(home, "Games/2Ship2Harkinan")
        tmp_home = "/tmp/gs_2ship_home"
        if os.path.exists(tmp_home):
            shutil.rmtree(tmp_home)
        os.makedirs(tmp_home, exist_ok=True)
        for sym in ("mm.o2r", "mods"):
            src = os.path.join(cwd, sym)
            if os.path.exists(src):
                os.symlink(src, os.path.join(tmp_home, sym))
        for cp in ("2ship2harkinian.json", "imgui.ini"):
            src = os.path.join(cwd, cp)
            if os.path.exists(src):
                shutil.copy2(src, os.path.join(tmp_home, cp))
        src_save = os.path.join(cwd, "saves")
        if os.path.isdir(src_save):
            shutil.copytree(src_save, os.path.join(tmp_home, "saves"))
        cmd = ["env", f"SHIP_HOME={tmp_home}", "./2ship.appimage"]
        return cwd, cmd
    elif preset == "ts2":
        import shutil
        cwd = os.path.join(home, "Games/TimeSplitters2")
        ts2_save = os.path.join(
            home,
            ".local/share/Steam/steamapps/common/Homefront_The_Revolution/TS2Save.bin",
        )
        ts2_bak = "/tmp/gs_ts2_save_backup.bin"
        if os.path.exists(ts2_save) and not os.path.exists(ts2_bak):
            shutil.copy2(ts2_save, ts2_bak)
        cmd = ["./launch-ts2.sh"]
        return cwd, cmd
    raise ValueError(f"Unknown preset: {preset}")


def run_inner_session(cwd: str, cmd: list[str], use_uinput: bool = False) -> int:
    """Runs inside `gamescope --backend headless --`."""
    os.environ["XDG_RUNTIME_DIR"] = XDG_RUNTIME_DIR
    disp = os.environ.get("DISPLAY", ":2")
    pad = VirtualXboxPad() if use_uinput else None
    if pad:
        time.sleep(0.4)

    child_env = {
        **os.environ,
        "DISPLAY": disp,
        "SDL_AUDIODRIVER": "dummy",
        "ENABLE_GAMESCOPE_WSI": "0",
    }
    if pad:
        child_env["SDL_GAMECONTROLLER_IGNORE_DEVICES_EXCEPT"] = "0x045e/0x028e"
    game_proc = subprocess.Popen(
        cmd,
        cwd=cwd,
        env=child_env,
        start_new_session=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    last_activity = [time.time()]
    shutting_down = [False]

    if os.path.exists(SOCK_PATH):
        os.unlink(SOCK_PATH)
    srv = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    srv.bind(SOCK_PATH)
    os.chmod(SOCK_PATH, 0o600)
    srv.listen(4)
    srv.settimeout(1.0)

    def get_pw_node() -> str | None:
        if os.path.exists(LOG_PATH):
            m = re.search(r"node ID:\s*(\d+)", open(LOG_PATH).read())
            if m:
                return m.group(1)
        return None

    def execute_step(step: str) -> None:
        parts = step.split(":")
        kind = parts[0]
        xenv = {**os.environ, "DISPLAY": disp}

        if kind == "wait":
            time.sleep(int(parts[1]) / 1000.0)
        elif kind == "pad":
            btn = parts[1].lower()
            dur_ms = int(parts[2]) if len(parts) > 2 else 120
            if btn.startswith("dpad_"):
                d = btn[5:]
                axis, val = ("hatx", -1) if d == "left" else ("hatx", 1) if d == "right" else ("haty", -1) if d == "up" else ("haty", 1)
                pad.emit(EV_ABS, ABS_AXES[axis][0], val)
                time.sleep(dur_ms / 1000.0)
                pad.emit(EV_ABS, ABS_AXES[axis][0], 0)
            else:
                code = BUTTON_CODES[btn]
                pad.emit(EV_KEY, code, 1)
                time.sleep(dur_ms / 1000.0)
                pad.emit(EV_KEY, code, 0)
            time.sleep(0.05)
        elif kind == "stick":
            side = parts[1].lower()  # left | right
            fx, fy = [max(-1.0, min(1.0, float(v))) for v in parts[2].split(",")]
            dur_ms = int(parts[3]) if len(parts) > 3 else 500
            ax_x = "lx" if side == "left" else "rx"
            ax_y = "ly" if side == "left" else "ry"
            # Note: +1.0 fy means UP/FORWARD -> -32767 in evdev ABS_Y!
            pad.emit(EV_ABS, ABS_AXES[ax_x][0], int(fx * 32767), syn=False)
            pad.emit(EV_ABS, ABS_AXES[ax_y][0], int(-fy * 32767), syn=True)
            time.sleep(dur_ms / 1000.0)
            pad.emit(EV_ABS, ABS_AXES[ax_x][0], 0, syn=False)
            pad.emit(EV_ABS, ABS_AXES[ax_y][0], 0, syn=True)
            time.sleep(0.05)
        elif kind == "trig":
            tname = parts[1].lower()  # lt | rt
            dur_ms = int(parts[2]) if len(parts) > 2 else 250
            pad.emit(EV_ABS, ABS_AXES[tname][0], 255)
            time.sleep(dur_ms / 1000.0)
            pad.emit(EV_ABS, ABS_AXES[tname][0], 0)
            time.sleep(0.05)
        elif kind == "chord":
            # e.g. chord:lt+a:300
            items = parts[1].lower().split("+")
            dur_ms = int(parts[2]) if len(parts) > 2 else 250
            for it in items:
                if it in ("lt", "rt"):
                    pad.emit(EV_ABS, ABS_AXES[it][0], 255, syn=False)
                elif it in BUTTON_CODES:
                    pad.emit(EV_KEY, BUTTON_CODES[it], 1, syn=False)
            pad.emit(EV_SYN, SYN_REPORT, 0, syn=False)
            time.sleep(dur_ms / 1000.0)
            for it in items:
                if it in ("lt", "rt"):
                    pad.emit(EV_ABS, ABS_AXES[it][0], 0, syn=False)
                elif it in BUTTON_CODES:
                    pad.emit(EV_KEY, BUTTON_CODES[it], 0, syn=False)
            pad.emit(EV_SYN, SYN_REPORT, 0, syn=False)
            time.sleep(0.05)
        elif kind == "key":
            subprocess.run(["xdotool", "search", "--name", ".", "windowactivate"], env=xenv, stderr=subprocess.DEVNULL)
            subprocess.run(["xdotool", "key", parts[1]], env=xenv)
            time.sleep(0.05)
        elif kind == "hold_key":
            dur_ms = int(parts[2]) if len(parts) > 2 else 500
            subprocess.run(["xdotool", "search", "--name", ".", "windowactivate"], env=xenv, stderr=subprocess.DEVNULL)
            subprocess.run(["xdotool", "keydown", parts[1]], env=xenv)
            time.sleep(dur_ms / 1000.0)
            subprocess.run(["xdotool", "keyup", parts[1]], env=xenv)
            time.sleep(0.05)
        elif kind == "mouse_rel":
            dx, dy = parts[1].split(",")
            subprocess.run(["xdotool", "mousemove_relative", "--", dx, dy], env=xenv)
            time.sleep(0.05)
        elif kind == "click":
            btn = parts[1]
            subprocess.run(["xdotool", "search", "--name", ".", "windowactivate"], env=xenv, stderr=subprocess.DEVNULL)
            subprocess.run(["xdotool", "click", btn], env=xenv)
            time.sleep(0.08)
        else:
            raise ValueError(f"Unknown action step: {step}")

    def cleanup(*_args) -> None:
        if shutting_down[0]:
            return
        shutting_down[0] = True
        try:
            srv.close()
        except Exception:
            pass
        if os.path.exists(SOCK_PATH):
            try:
                os.unlink(SOCK_PATH)
            except Exception:
                pass
        try:
            os.killpg(game_proc.pid, signal.SIGTERM)
            game_proc.wait(timeout=2.5)
        except Exception:
            try:
                os.killpg(game_proc.pid, signal.SIGKILL)
            except Exception:
                pass
        if pad:
            pad.close()
        try:
            os.kill(os.getppid(), signal.SIGTERM)
        except Exception:
            pass

    signal.signal(signal.SIGTERM, cleanup)
    signal.signal(signal.SIGINT, cleanup)

    try:
        while not shutting_down[0]:
            if game_proc.poll() is not None:
                break
            if time.time() - last_activity[0] > IDLE_TIMEOUT_SEC:
                break
            try:
                conn, _ = srv.accept()
            except socket.timeout:
                continue
            except OSError:
                break

            with conn:
                last_activity[0] = time.time()
                raw = conn.recv(16384).decode("utf-8").strip()
                if not raw:
                    continue
                req = json.loads(raw)
                op = req.get("op")

                if op == "status":
                    resp = {
                        "ok": True,
                        "display": disp,
                        "pwNode": get_pw_node(),
                        "wrapperPid": game_proc.pid,
                        "cmd": cmd,
                        "cwd": cwd,
                        "alive": game_proc.poll() is None,
                    }
                    conn.sendall((json.dumps(resp) + "\n").encode())
                elif op == "act":
                    steps = req.get("steps", [])
                    try:
                        for st in steps:
                            execute_step(st)
                        conn.sendall((json.dumps({"ok": True, "executed": steps}) + "\n").encode())
                    except Exception as ex:
                        conn.sendall((json.dumps({"ok": False, "error": str(ex)}) + "\n").encode())
                elif op == "frame":
                    pw = get_pw_node()
                    if not pw:
                        conn.sendall((json.dumps({"ok": False, "error": "No PipeWire node found"}) + "\n").encode())
                    else:
                        if os.path.exists(FRAME_PATH):
                            os.unlink(FRAME_PATH)
                        gst = (
                            f"gst-launch-1.0 -q pipewiresrc path={pw} num-buffers=1 "
                            f"! videoconvert ! videoscale ! video/x-raw,width=960,height=540 "
                            f"! jpegenc quality=88 ! filesink location={FRAME_PATH}"
                        )
                        r = subprocess.run(gst, shell=True, timeout=6)
                        ok = r.returncode == 0 and os.path.exists(FRAME_PATH)
                        conn.sendall((json.dumps({"ok": ok, "framePath": FRAME_PATH, "pwNode": pw}) + "\n").encode())
                elif op == "quit":
                    conn.sendall((json.dumps({"ok": True, "quitting": True}) + "\n").encode())
                    break
    finally:
        cleanup()
    return 0


def rpc_call(payload: dict, timeout: float = 30.0) -> dict:
    if not os.path.exists(SOCK_PATH):
        return {"ok": False, "error": "No active harness session"}
    s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    s.settimeout(timeout)
    try:
        s.connect(SOCK_PATH)
        s.sendall((json.dumps(payload) + "\n").encode())
        data = b""
        while not data.endswith(b"\n"):
            chunk = s.recv(16384)
            if not chunk:
                break
            data += chunk
        return json.loads(data.decode("utf-8")) if data else {"ok": False, "error": "Empty response"}
    except Exception as ex:
        return {"ok": False, "error": str(ex)}
    finally:
        s.close()


def main() -> int:
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="sub", required=True)

    p_safety = sub.add_parser("safety")
    p_safety.add_argument("--force", action="store_true")

    p_start = sub.add_parser("start")
    p_start.add_argument("--preset", choices=["perfect-dark", "soh", "2ship", "ts2"])
    p_start.add_argument("--stage", type=int)
    p_start.add_argument("--cwd")
    p_start.add_argument("--force", action="store_true")
    p_start.add_argument("--uinput", action="store_true")
    p_start.add_argument("cmd", nargs=argparse.REMAINDER)

    p_inner = sub.add_parser("_inner")
    p_inner.add_argument("--cwd", required=True)
    p_inner.add_argument("--uinput", action="store_true")
    p_inner.add_argument("cmd", nargs=argparse.REMAINDER)

    sub.add_parser("status")
    sub.add_parser("frame")
    sub.add_parser("quit")

    p_act = sub.add_parser("act")
    p_act.add_argument("steps", nargs="+")

    args = parser.parse_args()

    if args.sub == "safety":
        print(json.dumps(check_safety_interlocks(args.force)))
        return 0

    if args.sub == "_inner":
        cmd = args.cmd[1:] if args.cmd and args.cmd[0] == "--" else args.cmd
        return run_inner_session(args.cwd, cmd, use_uinput=args.uinput)

    if args.sub == "start":
        if os.path.exists(SOCK_PATH):
            st = rpc_call({"op": "status"}, timeout=2.0)
            if st.get("ok") and st.get("alive"):
                print(json.dumps({"ok": False, "error": "Session already active. Run quit first.", "session": st}))
                return 1
            try:
                os.unlink(SOCK_PATH)
            except Exception:
                pass

        interlock = check_safety_interlocks(args.force)
        if not interlock["safe"]:
            print(json.dumps({"ok": False, "error": "Safety interlock blocked launch", "interlock": interlock}))
            return 1

        if args.preset:
            cwd, cmd = resolve_preset(args.preset, args.stage)
        else:
            raw_cmd = args.cmd[1:] if args.cmd and args.cmd[0] == "--" else args.cmd
            if not args.cwd or not raw_cmd:
                print(json.dumps({"ok": False, "error": "Specify --preset or --cwd <dir> -- <cmd>"}))
                return 2
            cwd, cmd = args.cwd, raw_cmd

        os.makedirs(XDG_RUNTIME_DIR, exist_ok=True)
        log_f = open(LOG_PATH, "w")
        full_cmd = [
            "gamescope",
            "--backend",
            "headless",
            "-W",
            "1280",
            "-H",
            "720",
            "--",
            sys.executable,
            os.path.abspath(__file__),
            "_inner",
            "--cwd",
            cwd,
            *(["--uinput"] if args.uinput else []),
            "--",
            *cmd,
        ]
        env = {**os.environ, "XDG_RUNTIME_DIR": XDG_RUNTIME_DIR}
        subprocess.Popen(
            full_cmd,
            env=env,
            stdin=subprocess.DEVNULL,
            stdout=log_f,
            stderr=subprocess.STDOUT,
            start_new_session=True,
        )

        # Wait up to 8s for Unix socket + PipeWire node to come ready
        for _ in range(32):
            time.sleep(0.25)
            st = rpc_call({"op": "status"}, timeout=1.5)
            if st.get("ok") and st.get("pwNode"):
                print(json.dumps(st))
                return 0
        print(json.dumps({"ok": False, "error": "Timed out waiting for headless session startup"}))
        return 1

    if args.sub == "status":
        st = rpc_call({"op": "status"}, timeout=2.0)
        st["interlock"] = check_safety_interlocks(False)
        print(json.dumps(st))
        return 0

    if args.sub == "act":
        res = rpc_call({"op": "act", "steps": args.steps}, timeout=60.0)
        print(json.dumps(res))
        return 0 if res.get("ok") else 1

    if args.sub == "frame":
        res = rpc_call({"op": "frame"}, timeout=10.0)
        print(json.dumps(res))
        return 0 if res.get("ok") else 1

    if args.sub == "quit":
        res = rpc_call({"op": "quit"}, timeout=6.0)
        for _ in range(20):
            time.sleep(0.25)
            if len(check_safety_interlocks(False)["runningGames"]) == 0:
                break
        if any("TimeSplitters2.exe" in g for g in check_safety_interlocks(False)["runningGames"]):
            subprocess.run(["pkill", "-TERM", "-f", "TimeSplitters2.exe"], stderr=subprocess.DEVNULL)
            time.sleep(0.6)
        ts2_bak = "/tmp/gs_ts2_save_backup.bin"
        if os.path.exists(ts2_bak):
            import shutil
            ts2_save = os.path.expanduser(
                "~/.local/share/Steam/steamapps/common/Homefront_The_Revolution/TS2Save.bin"
            )
            try:
                if os.path.isdir(os.path.dirname(ts2_save)):
                    shutil.copy2(ts2_bak, ts2_save)
                os.unlink(ts2_bak)
            except Exception:
                pass
        if os.path.exists(FRAME_PATH):
            try:
                os.unlink(FRAME_PATH)
            except Exception:
                pass
        print(json.dumps({"ok": True, "previous": res, "after": check_safety_interlocks(False)}))
        return 0

    return 0


if __name__ == "__main__":
    sys.exit(main())
