#!/bin/sh
set -eu

cd "$(dirname "$0")"
release=extension-latest
archive=iol-insights-chrome.zip
destination=dist/extension/iol-insights.zip
digest=$(gh release view "$release" --repo paiput/iol --json assets --jq '.assets[] | select(.name == "iol-insights-chrome.zip") | .digest')
mkdir -p dist/extension dist/fonts
gh release download "$release" --repo paiput/iol --pattern "$archive" --output "$destination" --clobber
test "sha256:$(shasum -a 256 "$destination" | cut -d ' ' -f 1)" = "$digest"
unzip -tq "$destination"
version=$(unzip -p "$destination" manifest.json | jq -er '
  select(.manifest_version == 3 and .name == "IOL Insights" and .host_permissions == ["https://iol-api.vercel.app/*"])
  | .version | select(test("^[0-9]+(\\.[0-9]+){2,3}$"))')
unzip -p "$destination" icon/128.png > dist/extension/icon.png
for asset in barlow-400.woff2 barlow-500.woff2 barlow-600.woff2 OFL.txt; do
  unzip -p "$destination" "fonts/$asset" > "dist/fonts/$asset"
done
sed "s/{{VERSION}}/$version/g" index.html > dist/index.html
cp vercel.json dist/vercel.json
echo "Prepared IOL Insights $version"
