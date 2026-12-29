"""Kriyant dev local terminal. Start in the folder where commands should run."""
import asyncio
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys

try:
    from websockets.asyncio.server import serve
    from websockets.exceptions import ConnectionClosed
except ImportError:
    sys.exit("Run python -m pip install websockets==15.0.1 then start this script again.")

ORIGIN = "https://kriyant-studio.vercel.app"


def execute(command):
    # Each invocation has a fresh shell. Only the working directory persists.
    if command == "pwd":
        return str(Path.cwd())
    if command.startswith("cd "):
        os.chdir(Path(command[3:].strip().strip('"')).expanduser())
        return str(Path.cwd())
    args = (["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", command]
            if os.name == "nt" else ["/bin/sh", "-c", command])
    result = subprocess.run(args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT, timeout=45)
    return result.stdout[:32000].decode(errors="replace") + f"\nExit {result.returncode}"


async def main():
    key = secrets.token_urlsafe(24)
    finished = asyncio.Event()
    claimed = False

    async def connect(ws):
        nonlocal claimed
        try:
            token = await asyncio.wait_for(ws.recv(), 10)
            if claimed or not isinstance(token, str) or not secrets.compare_digest(token.encode(), key.encode()):
                return
            claimed = True
        except (TimeoutError, ConnectionClosed):
            return
        try:
            await ws.send(json.dumps({"type": "banner", "data": f"Local folder: {Path.cwd()}"}))
            async with asyncio.timeout(1800):
                async for line in ws:
                    if not isinstance(line, str):
                        break
                    command = line.strip()
                    if not command or any(not c.isprintable() for c in command):
                        continue
                    print("Requested local command:", repr(command))
                    answer = await asyncio.to_thread(input, "Run this command? [y/N] ")
                    if ws.close_code is not None:
                        break
                    try:
                        output = await asyncio.to_thread(execute, command) if answer.lower() == "y" else "Declined locally."
                    except (OSError, subprocess.TimeoutExpired) as error:
                        output = str(error)
                    await ws.send(json.dumps({"type": "out", "data": output}))
        except (TimeoutError, ConnectionClosed, EOFError):
            pass
        finally:
            finished.set()

    async with serve(connect, "127.0.0.1", 18761, origins=[ORIGIN], max_size=4096):
        print("Only paste this one-time code in Terminal on", ORIGIN, flush=True)
        print(key, flush=True)
        await asyncio.wait_for(finished.wait(), 1980)


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except (KeyboardInterrupt, TimeoutError):
        print("Session ended.")
    except OSError as error:
        print("Cannot start the local terminal. Check that port 18761 is free.", error)
