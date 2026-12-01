#!/usr/bin/env bash
# Starts a Sparrow hub that signs people in with the local Zitadel (setup.sh must have run), plus an "echo"
# service node, and prints an invite link. The hub listens on 127.0.0.1:4451 (WebSocket and web endpoints,
# plain HTTP) and 127.0.0.1:4450/udp (WebTransport, self-signed). Stop with Ctrl+C.
set -euo pipefail
cd "$(dirname "$0")"
ROOT=$(cd ../../.. && pwd)
mkdir -p state/bin state/hub
(cd "$ROOT/go" && go build -o "$OLDPWD/state/bin/sparrow" ./cmd/sparrow)

read -r CLIENT USER < <(python3 -c 'import json;d=json.load(open("state/zitadel.json"));print(d["clientId"], d["userId"])')
ADMIN=$(head -c 18 /dev/urandom | base64 | tr -dc 'A-Za-z0-9')
cat > state/hub.json <<JSON
{
  "webtransport": "127.0.0.1:4450",
  "websocket": "127.0.0.1:4451",
  "websocketPlain": true,
  "selfSigned": true,
  "hosts": ["127.0.0.1", "localhost"],
  "dataDir": "$PWD/state/hub",
  "bootstrap": [{"principal": "user:admin", "credential": "$ADMIN"}],
  "web": {"minHostApi": "3.0.0", "oidc": {"issuer": "http://127.0.0.1:8080", "clientId": "$CLIENT"}},
  "allowedOrigins": ["*"],
  "log": "info"
}
JSON
state/bin/sparrow hub -config state/hub.json -addr-file state/addrs.json &
HUB=$!
ECHO=""
trap 'kill $HUB $ECHO 2>/dev/null; wait' EXIT INT TERM
for _ in $(seq 50); do [ -s state/addrs.json ] && break; sleep 0.2; done

WS=ws://127.0.0.1:4451/sparrow/ws
state/bin/sparrow admin -url "$WS" -token "$ADMIN" set-secret echo-cred dev-echo-secret >/dev/null 2>&1 || true  # exists after the first run
cat > state/doc.json <<JSON
{"nodes": {"echo": {"link": {"credential": "echo-cred"}}},
 "policy": [["user:$USER", "*", "manage"]]}
JSON
state/bin/sparrow admin -url "$WS" -token "$ADMIN" commit -confirm state/doc.json >/dev/null
state/bin/sparrow echo -id echo -hub "$WS" -credential dev-echo-secret &
ECHO=$!

LINK="sparrow://connect?url=$(python3 -c 'import urllib.parse;print(urllib.parse.quote("http://127.0.0.1:4451", safe=""))')&name=Sparrow%20Dev%20Hub&auth=oidc"
echo "$LINK" > state/invite.txt
echo
echo "Hub ready. Invite link (also in state/invite.txt):"
echo "  $LINK"
echo "Address only: http://127.0.0.1:4451"
wait $HUB
