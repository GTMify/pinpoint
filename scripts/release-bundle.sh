#!/usr/bin/env bash
# Builds the teammate download in dist-release/:
#   Pinpoint-<version>[-team].zip
#     pinpoint-extension/          the production extension (Chrome: Load unpacked)
#     Pinpoint setup guide.html    the setup guide (release/guide.html)
# and the Chrome Web Store upload, pinpoint-<version>-chrome-web-store.zip.
#
# If release/internal.json exists (git-ignored), the guide lists GTMify's dev environments
# and the zip is named -team: share it privately. --public leaves them out, for a GitHub
# release on the public repo.
set -euo pipefail
cd "$(dirname "$0")/.."

public=""
[[ "${1:-}" == "--public" ]] && public="--public"

version=$(node -p "require('./packages/extension/package.json').version")
suffix="-team"
[[ -n "$public" || ! -f release/internal.json ]] && suffix=""
name="Pinpoint-$version$suffix"
out=dist-release

pnpm --filter @pinpoint/extension build
rm -rf "${out:?}/$name" "$out/$name.zip"
mkdir -p "$out/$name"
cp -R packages/extension/.output/chrome-mv3 "$out/$name/pinpoint-extension"
node release/build-guide.mjs "$out/$name/Pinpoint setup guide.html" $public
(cd "$out" && zip -qr -X "$name.zip" "$name")

pnpm --filter @pinpoint/extension zip:store
cp "packages/extension/.output/pinpoint-$version-chrome-web-store.zip" "$out/"

echo
echo "Teammate download: $out/$name.zip"
[[ -n "$suffix" ]] && echo "  (lists internal dev environments: share privately, not on a public release)"
echo "Store upload:      $out/pinpoint-$version-chrome-web-store.zip"
