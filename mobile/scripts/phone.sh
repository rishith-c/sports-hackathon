#!/bin/zsh
# Builds the finished app (page and code inside, no Mac needed afterwards), then installs and opens it on an iPhone.
# npm run phone               the only connected iPhone
# npm run phone -- <id>       a certain one, see: xcrun devicectl list devices
set -e
cd "${0:h}/.."
phone=$1
if [[ -z $phone ]]; then
  phones=(${(f)"$(xcrun devicectl list devices --hide-headers --hide-default-columns --columns Identifier --filter "State BEGINSWITH 'connected' OR State BEGINSWITH 'available'" | grep -Eo '[0-9A-F]{8}-[0-9A-F-]{16,}' || true)"})
  [[ ${#phones} == 1 ]] || { echo "Found ${#phones} connected iPhones. Plug one in and unlock it, or give its id."; exit 1 }
  phone=$phones[1]
fi
app=${SOMATIC_BUILD:-build}
xcodebuild -quiet -project ios/Somatic.xcodeproj -scheme Somatic -configuration Release \
  -destination 'generic/platform=iOS' -derivedDataPath $app ARCHS=arm64 ONLY_ACTIVE_ARCH=NO build
xcrun devicectl device install app --device $phone $app/Build/Products/Release-iphoneos/Somatic.app
xcrun devicectl device process launch --terminate-existing --device $phone com.somatic.app
