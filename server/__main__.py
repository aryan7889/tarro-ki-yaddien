"""python -m server            open to phones on the same Wi-Fi (no microphone there: phones need https for that)
python -m server --tunnel   an https address through Cloudflare, so phones can record. Anyone with a link can reach it.
python -m server --local    only this computer"""
import os
import re
import shutil
import subprocess
import sys
import threading

import uvicorn

from server.app import DIST, lan_address

PORT = 8000


def open_tunnel():
    """Starts cloudflared and uses the address it is given for every join link made from now on."""
    program = shutil.which("cloudflared") or r"C:\Program Files (x86)\cloudflared\cloudflared.exe"
    try:
        tunnel = subprocess.Popen([program, "tunnel", "--no-autoupdate", "--url", f"http://127.0.0.1:{PORT}"],
                                  stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True, encoding="utf-8", errors="replace")
    except FileNotFoundError:
        sys.exit("cloudflared is not installed. Run: winget install Cloudflare.cloudflared")

    def watch():
        for line in tunnel.stderr:
            address = re.search(r"https://(?!api\.)[a-z0-9-]+\.trycloudflare\.com", line)
            if address and "PUBLIC_URL" not in os.environ:
                os.environ["PUBLIC_URL"] = address[0]
                print(f"Phones, from anywhere: {address[0]}\n"
                      "This address is new each time, so make new join links after a restart.", flush=True)
        print("The tunnel has closed.", flush=True)

    threading.Thread(target=watch, daemon=True).start()
    return tunnel


if __name__ == "__main__":
    if not (DIST / "index.html").exists():
        sys.exit("The pages are not built yet. Run: cd web && npm run build")
    wifi = not {"--local", "--tunnel"} & set(sys.argv)
    print(f"This computer: http://localhost:{PORT}", flush=True)
    if wifi:
        print(f"Phones on the same Wi-Fi: http://{lan_address()}:{PORT}", flush=True)
    tunnel = open_tunnel() if "--tunnel" in sys.argv else None
    try:
        # No access log: join links are secret and would be written into it.
        uvicorn.run("server.app:app", host="0.0.0.0" if wifi else "127.0.0.1", port=PORT, access_log=False, log_level="warning")
    finally:
        if tunnel:
            tunnel.terminate()
