#!/usr/bin/env bash
# Creates the Sparrow project, a native OIDC app for the desktop and a test user in the local Zitadel
# (compose.yml). Writes state/zitadel.json (client ID, user ID) and state/test-login.txt (the test user's login).
set -euo pipefail
cd "$(dirname "$0")"
Z=http://127.0.0.1:8080
PAT=$(cat state/setup.pat)
api() { curl -sf -X "$1" "$Z$2" -H "Authorization: Bearer $PAT" -H 'Content-Type: application/json' ${3:+-d "$3"}; }

project=$(api POST /management/v1/projects '{"name":"Sparrow","projectRoleAssertion":true}' | python3 -c 'import sys,json;print(json.load(sys.stdin)["id"])')

# Native app: authorization code + PKCE, no secret; JWT access tokens so the hub can verify them offline;
# refresh tokens so the desktop stays signed in. devMode allows the http loopback redirect.
app=$(api POST "/management/v1/projects/$project/apps/oidc" '{
  "name": "Sparrow Desktop",
  "redirectUris": ["http://127.0.0.1/callback", "http://localhost/callback"],
  "responseTypes": ["OIDC_RESPONSE_TYPE_CODE"],
  "grantTypes": ["OIDC_GRANT_TYPE_AUTHORIZATION_CODE", "OIDC_GRANT_TYPE_REFRESH_TOKEN"],
  "appType": "OIDC_APP_TYPE_NATIVE",
  "authMethodType": "OIDC_AUTH_METHOD_TYPE_NONE",
  "accessTokenType": "OIDC_TOKEN_TYPE_JWT",
  "accessTokenRoleAssertion": true,
  "devMode": true
}')
client=$(echo "$app" | python3 -c 'import sys,json;print(json.load(sys.stdin)["clientId"])')

password="Sp-$(head -c 9 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 10)-7a"
user=$(api POST /management/v1/users/human/_import "{
  \"userName\": \"alice\",
  \"profile\": {\"firstName\": \"Alice\", \"lastName\": \"Tester\", \"displayName\": \"Alice Tester\"},
  \"email\": {\"email\": \"alice@sparrow.localhost\", \"isEmailVerified\": true},
  \"password\": \"$password\",
  \"passwordChangeRequired\": false
}" | python3 -c 'import sys,json;print(json.load(sys.stdin)["userId"])')

cat > state/zitadel.json <<JSON
{"issuer": "$Z", "projectId": "$project", "clientId": "$client", "userId": "$user"}
JSON
printf 'Zitadel test login (local dev only)\nuser: alice\npassword: %s\n' "$password" > state/test-login.txt
chmod 600 state/test-login.txt
echo "project=$project client=$client user=$user"
