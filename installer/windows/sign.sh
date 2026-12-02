#!/usr/bin/env bash
# PLAN-011 — Authenticode-sign one Windows .exe with jsign (https://ebourg.github.io/jsign/), so
# Windows shows "DGSports" as the publisher instead of "Unknown publisher".
#
#   installer/windows/sign.sh <file.exe>
#
# build.sh calls it for DGSports.exe and the setup .exe, and makensis calls it for the
# uninstaller (installer.nsi → !uninstfinalize). It can also be run by hand.
#
# Settings: SIGN_* environment variables, else installer/windows/sign.env (git-ignored — copy
# sign.env.example). Never prints a password, token or key.
#
#   SIGN_STORETYPE  jsign --storetype: PKCS12 (a .pfx/.p12 file), YUBIKEY, PKCS11, ESIGNER,
#                   TRUSTEDSIGNING, DIGICERTONE, AZUREKEYVAULT, GOOGLECLOUD, … (required)
#   SIGN_KEYSTORE   jsign --keystore: the .pfx file, the PKCS#11 config, or the service's address
#   SIGN_STOREPASS  jsign --storepass: the file / token PIN / service credentials
#   SIGN_ALIAS      jsign --alias: which key (optional for a .pfx with one key)
#   SIGN_KEYPASS    jsign --keypass (optional; some services use it, e.g. eSigner's TOTP secret)
#   SIGN_CERTFILE   jsign --certfile: the certificate chain, when the store doesn't hold it
#   SIGN_TSAURL     timestamp server (default http://timestamp.digicert.com) — a timestamped
#                   signature stays valid after the certificate expires
#   SIGN_NAME       the program name shown by Windows (default "DGSports")
#   SIGN_URL        a link shown with the signature (optional)
#   JSIGN           the jsign command (default: jsign on the PATH — macOS: brew install jsign;
#                   elsewhere e.g. JSIGN="java -jar /path/to/jsign.jar")
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
die() { printf '\033[31m!! sign: %s\033[0m\n' "$*" >&2; exit 1; }

FILE="${1:-}"
CHECK_ONLY=0
if [[ "$FILE" == "--check" ]]; then
  CHECK_ONLY=1 # build.sh: settings and jsign present? (before the long build)
else
  [[ -n "$FILE" && -f "$FILE" ]] || die "usage: sign.sh <file.exe> | --check (got '${FILE}')"
fi

# sign.env fills in only what the environment doesn't already set
if [[ -f "$HERE/sign.env" ]]; then
  while IFS= read -r line || [[ -n "$line" ]]; do
    line="${line%$'\r'}"
    if [[ "$line" =~ ^[[:space:]]*(#|$) ]]; then continue; fi
    [[ "$line" =~ ^[[:space:]]*(SIGN_[A-Z]+|JSIGN)=(.*)$ ]] || continue
    key="${BASH_REMATCH[1]}"
    value="${BASH_REMATCH[2]}"
    # "quoted" / 'quoted' values are taken whole; otherwise a trailing " # comment" goes
    if [[ "$value" =~ ^\"([^\"]*)\"([[:space:]]+#.*)?[[:space:]]*$ || "$value" =~ ^\'([^\']*)\'([[:space:]]+#.*)?[[:space:]]*$ ]]; then
      value="${BASH_REMATCH[1]}"
    elif [[ "$value" =~ ^[[:space:]]*#.*$ ]]; then
      value=""
    elif [[ "$value" =~ ^(.*[^[:space:]])[[:space:]]+#.*$ ]]; then
      value="${BASH_REMATCH[1]}"
    fi
    if [[ -z "${!key:-}" ]]; then export "$key=$value"; fi
  done < "$HERE/sign.env"
fi

[[ -n "${SIGN_STORETYPE:-}" ]] || die "SIGN_STORETYPE isn't set (installer/windows/sign.env — see sign.env.example)"

# A relative keystore / certfile path is relative to installer/windows/
resolve() { [[ -z "$1" || "$1" == /* || "$1" =~ ^[A-Za-z]: || "$1" == *://* ]] && printf '%s' "$1" || printf '%s' "$HERE/$1"; }

# shellcheck disable=SC2206 — JSIGN may be a command with arguments ("java -jar jsign.jar")
JSIGN_CMD=(${JSIGN:-jsign})
command -v "${JSIGN_CMD[0]}" >/dev/null ||
  die "${JSIGN_CMD[0]} is missing (macOS: brew install jsign; or set JSIGN=\"java -jar /path/to/jsign.jar\")"
case "$SIGN_STORETYPE" in
  PKCS12 | JKS | JCEKS)
    [[ -f "$(resolve "${SIGN_KEYSTORE:-}")" ]] || die "SIGN_KEYSTORE file not found: ${SIGN_KEYSTORE:-(empty)}" ;;
esac
if [[ $CHECK_ONLY -eq 1 ]]; then
  echo "signing with $SIGN_STORETYPE"
  exit 0
fi

args=(--storetype "$SIGN_STORETYPE")
case "$SIGN_STORETYPE" in
  PKCS12 | JKS | JCEKS | PKCS11)
    if [[ -n "${SIGN_KEYSTORE:-}" ]]; then args+=(--keystore "$(resolve "$SIGN_KEYSTORE")"); fi ;;
  *)
    if [[ -n "${SIGN_KEYSTORE:-}" ]]; then args+=(--keystore "$SIGN_KEYSTORE"); fi ;;
esac
if [[ -n "${SIGN_STOREPASS:-}" ]]; then args+=(--storepass "$SIGN_STOREPASS"); fi
if [[ -n "${SIGN_ALIAS:-}" ]]; then args+=(--alias "$SIGN_ALIAS"); fi
if [[ -n "${SIGN_KEYPASS:-}" ]]; then args+=(--keypass "$SIGN_KEYPASS"); fi
if [[ -n "${SIGN_CERTFILE:-}" ]]; then args+=(--certfile "$(resolve "$SIGN_CERTFILE")"); fi
args+=(--tsaurl "${SIGN_TSAURL:-http://timestamp.digicert.com}" --tsmode RFC3161 --tsretries 3 --tsretrywait 10)
args+=(--alg SHA-256 --name "${SIGN_NAME:-DGSports}" --replace)
if [[ -n "${SIGN_URL:-}" ]]; then args+=(--url "$SIGN_URL"); fi

# jsign's own output could echo a credential in an error — mask the secrets before showing it
mask() {
  local text="$1" secret
  for secret in "${SIGN_STOREPASS:-}" "${SIGN_KEYPASS:-}"; do
    if [[ -n "$secret" ]]; then text="${text//"$secret"/***}"; fi
  done
  printf '%s\n' "$text"
}

if ! output="$("${JSIGN_CMD[@]}" "${args[@]}" "$FILE" 2>&1)"; then
  mask "$output" >&2
  die "signing $(basename "$FILE") failed"
fi
echo "signed $(basename "$FILE") ($SIGN_STORETYPE)"
