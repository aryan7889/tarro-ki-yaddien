"""python -m server          open to phones on the same Wi-Fi
python -m server --local  only this computer"""
import sys

import uvicorn

from server.app import DIST, lan_address

PORT = 8000

if __name__ == "__main__":
    if not (DIST / "index.html").exists():
        sys.exit("The pages are not built yet. Run: cd web && npm run build")
    local = "--local" in sys.argv
    print(f"This computer: http://localhost:{PORT}")
    if not local:
        print(f"Phones on the same Wi-Fi: http://{lan_address()}:{PORT}")
    # No access log: join links are secret and would be written into it.
    uvicorn.run("server.app:app", host="127.0.0.1" if local else "0.0.0.0", port=PORT, access_log=False, log_level="warning")
