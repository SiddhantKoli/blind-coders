#!/usr/bin/env bash
# shellcheck disable=SC1091,2154

set -e

if [[ "${VSCODE_QUALITY}" == "insider" ]]; then
  cp -rp src/insider/* vscode/
else
  cp -rp src/stable/* vscode/
fi

cp -f LICENSE vscode/LICENSE.txt

cd vscode || { echo "'vscode' dir not found"; exit 1; }

{ set +x; } 2>/dev/null

# {{{ product.json
cp product.json{,.bak}

setpath() {
  local jsonTmp
  { set +x; } 2>/dev/null
  jsonTmp=$( jq --arg 'value' "${3}" "setpath(path(.${2}); \$value)" "${1}.json" )
  echo "${jsonTmp}" > "${1}.json"
  set -x
}

setpath_json() {
  local jsonTmp
  { set +x; } 2>/dev/null
  jsonTmp=$( jq --argjson 'value' "${3}" "setpath(path(.${2}); \$value)" "${1}.json" )
  echo "${jsonTmp}" > "${1}.json"
  set -x
}

setpath "product" "checksumFailMoreInfoUrl" "https://go.microsoft.com/fwlink/?LinkId=828886"
setpath "product" "documentationUrl" "https://go.microsoft.com/fwlink/?LinkID=533484#vscode"
setpath_json "product" "extensionsGallery" '{"serviceUrl": "https://open-vsx.org/vscode/gallery", "itemUrl": "https://open-vsx.org/vscode/item", "latestUrlTemplate": "https://open-vsx.org/vscode/gallery/{publisher}/{name}/latest", "controlUrl": "https://raw.githubusercontent.com/EclipseFdn/publish-extensions/refs/heads/master/extension-control/extensions.json"}'

setpath "product" "introductoryVideosUrl" "https://go.microsoft.com/fwlink/?linkid=832146"
setpath "product" "keyboardShortcutsUrlLinux" "https://go.microsoft.com/fwlink/?linkid=832144"
setpath "product" "keyboardShortcutsUrlMac" "https://go.microsoft.com/fwlink/?linkid=832143"
setpath "product" "keyboardShortcutsUrlWin" "https://go.microsoft.com/fwlink/?linkid=832145"
setpath "product" "licenseUrl" "https://github.com/SiddhantKoli/blind-coders/blob/master/LICENSE"
setpath_json "product" "linkProtectionTrustedDomains" '["https://open-vsx.org"]'
setpath "product" "releaseNotesUrl" "https://go.microsoft.com/fwlink/?LinkID=533483#vscode"
setpath "product" "reportIssueUrl" "https://github.com/SiddhantKoli/blind-coders/issues/new"
setpath "product" "requestFeatureUrl" "https://go.microsoft.com/fwlink/?LinkID=533482"
setpath "product" "tipsAndTricksUrl" "https://go.microsoft.com/fwlink/?linkid=852118"
setpath "product" "twitterUrl" "https://go.microsoft.com/fwlink/?LinkID=533687"

if [[ "${DISABLE_UPDATE}" != "yes" ]]; then
  setpath "product" "updateUrl" "https://raw.githubusercontent.com/SiddhantKoli/blind-coders/refs/heads/master"

  if [[ "${VSCODE_QUALITY}" == "insider" ]]; then
    setpath "product" "downloadUrl" "https://github.com/SiddhantKoli/blind-coders/releases"
  else
    setpath "product" "downloadUrl" "https://github.com/SiddhantKoli/blind-coders/releases"
  fi
fi

# if [[ "${OS_NAME}" == "windows" ]]; then
#   setpath_json "product" "win32VersionedUpdate" "true"
# fi

if [[ "${VSCODE_QUALITY}" == "insider" ]]; then
  setpath "product" "nameShort" "Blind Coders - Insiders"
  setpath "product" "nameLong" "Blind Coders - Insiders"
  setpath "product" "applicationName" "blindcoders-insiders"
  setpath "product" "dataFolderName" ".blindcoders-insiders"
  setpath "product" "linuxIconName" "blindcoders-insiders"
  setpath "product" "quality" "insider"
  setpath "product" "urlProtocol" "blindcoders-insiders"
  setpath "product" "serverApplicationName" "blindcoders-server-insiders"
  setpath "product" "serverDataFolderName" ".blindcoders-server-insiders"
  setpath "product" "darwinBundleIdentifier" "com.blindcoders.BlindCodersInsiders"
  setpath "product" "win32AppUserModelId" "Blind Coders.BlindCodersInsiders"
  setpath "product" "win32DirName" "Blind Coders Insiders"
  setpath "product" "win32MutexName" "blindcodersinsiders"
  setpath "product" "win32NameVersion" "Blind Coders Insiders"
  setpath "product" "win32RegValueName" "BlindCodersInsiders"
  setpath "product" "win32ShellNameShort" "Blind Coders Insiders"
  setpath "product" "win32AppId" "{{7C691807-7D8E-49FE-ABA3-16DE1F8068B4}"
  setpath "product" "win32x64AppId" "{{27D1DDC8-0796-4CE2-806A-7FECAA965714}"
  setpath "product" "win32arm64AppId" "{{C6E31F26-03C9-405A-B666-98B58C9FDD2F}"
  setpath "product" "win32UserAppId" "{{D0C16CC0-D6D5-4846-A385-93071150D08F}"
  setpath "product" "win32x64UserAppId" "{{F4F1B18C-EF37-40D3-A9B3-E734901F0D37}"
  setpath "product" "win32arm64UserAppId" "{{E8331BB1-7D6A-4864-A0FB-566F7BCC1949}"
  setpath "product" "tunnelApplicationName" "blindcoders-insiders-tunnel"
  setpath "product" "win32TunnelServiceMutex" "blindcodersinsiders-tunnelservice"
  setpath "product" "win32TunnelMutex" "blindcodersinsiders-tunnel"
  setpath "product" "win32ContextMenu.x64.clsid" "059D7BC7-F9D0-400D-9540-4263C70395A9"
  setpath "product" "win32ContextMenu.arm64.clsid" "27F49865-2E9F-47CC-A61F-E4777B37B0B2"
else
  setpath "product" "nameShort" "Blind Coders"
  setpath "product" "nameLong" "Blind Coders"
  setpath "product" "applicationName" "blindcoders"
  setpath "product" "linuxIconName" "blindcoders"
  setpath "product" "quality" "stable"
  setpath "product" "urlProtocol" "blindcoders"
  setpath "product" "serverApplicationName" "blindcoders-server"
  setpath "product" "serverDataFolderName" ".blindcoders-server"
  setpath "product" "darwinBundleIdentifier" "com.blindcoders"
  setpath "product" "win32AppUserModelId" "Blind Coders.Blind Coders"
  setpath "product" "win32DirName" "Blind Coders"
  setpath "product" "win32MutexName" "blindcoders"
  setpath "product" "win32NameVersion" "Blind Coders"
  setpath "product" "win32RegValueName" "Blind Coders"
  setpath "product" "win32ShellNameShort" "Blind Coders"
  setpath "product" "win32AppId" "{{DA5DA119-0919-4183-9112-1C4C22970AB2}"
  setpath "product" "win32x64AppId" "{{1CFD3735-39E8-4B23-8E28-93B4AFAAF53F}"
  setpath "product" "win32arm64AppId" "{{8199A955-6AE6-4865-87D5-8C9F6629A893}"
  setpath "product" "win32UserAppId" "{{2683837E-CECC-4F0B-8BC7-B0AC24C5A22E}"
  setpath "product" "win32x64UserAppId" "{{3AF7F140-B1A8-4A39-BC6F-FFE0C6C0B5E5}"
  setpath "product" "win32arm64UserAppId" "{{8A26F49A-556A-4577-BDBD-57DDD920501B}"
  setpath "product" "tunnelApplicationName" "blindcoders-tunnel"
  setpath "product" "win32TunnelServiceMutex" "blindcoders-tunnelservice"
  setpath "product" "win32TunnelMutex" "blindcoders-tunnel"
  setpath "product" "win32ContextMenu.x64.clsid" "BAE8D6BE-2ED4-4EDC-A9F6-D83A01404999"
  setpath "product" "win32ContextMenu.arm64.clsid" "0BE472D5-3033-4541-8DF7-31BD2938D1C7"
fi

setpath_json "product" "tunnelApplicationConfig" '{}'

jsonTmp=$( jq -s '.[0] * .[1]' product.json ../product.json )
echo "${jsonTmp}" > product.json && unset jsonTmp

cat product.json
# }}}

# include common functions
. ../utils.sh

# {{{ apply patches

echo "APP_NAME=\"${APP_NAME}\""
echo "APP_NAME_LC=\"${APP_NAME_LC}\""
echo "ASSETS_REPOSITORY=\"${ASSETS_REPOSITORY}\""
echo "BINARY_NAME=\"${BINARY_NAME}\""
echo "GH_REPO_PATH=\"${GH_REPO_PATH}\""
echo "GLOBAL_DIRNAME=\"${GLOBAL_DIRNAME}\""
echo "ORG_NAME=\"${ORG_NAME}\""
echo "TUNNEL_APP_NAME=\"${TUNNEL_APP_NAME}\""

if [[ "${DISABLE_UPDATE}" == "yes" ]]; then
  apply_patch ../patches/00-update-disable.patch.yet
fi

for file in ../patches/*.json; do
  if [[ -f "${file}" ]]; then
    apply_actions "${file}"
  fi
done

for file in ../patches/*.patch; do
  if [[ -f "${file}" ]]; then
    apply_patch "${file}"
  fi
done

if [[ "${VSCODE_QUALITY}" == "insider" ]]; then
  for file in ../patches/insider/*.patch; do
    if [[ -f "${file}" ]]; then
      apply_patch "${file}"
    fi
  done
fi

if [[ -d "../patches/${OS_NAME}/" ]]; then
  for file in "../patches/${OS_NAME}/"*.patch; do
    if [[ -f "${file}" ]]; then
      apply_patch "${file}"
    fi
  done
fi

for file in ../patches/user/*.patch; do
  if [[ -f "${file}" ]]; then
    apply_patch "${file}"
  fi
done
# }}}

set -x

# {{{ bundle Blind Coders voice extension
# Must run before `npm ci` inside vscode/ so the extension is in place for
# the build's extension install/compile steps. See scripts/bundle-extension.sh.
../scripts/bundle-extension.sh
# }}}

# {{{ install dependencies
export ELECTRON_SKIP_BINARY_DOWNLOAD=1
export PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1

if [[ "${OS_NAME}" == "linux" ]]; then
  export VSCODE_SKIP_NODE_VERSION_CHECK=1

  if [[ "${npm_config_arch}" == "arm" ]]; then
    export npm_config_arm_version=7
  fi
elif [[ "${OS_NAME}" == "windows" ]]; then
  if [[ "${npm_config_arch}" == "arm" ]]; then
    export npm_config_arm_version=7
  fi
else
  if [[ "${CI_BUILD}" != "no" ]]; then
    clang++ --version
  fi
fi

node build/npm/preinstall.ts

for i in {1..5}; do # try 5 times
  if [[ "${CI_BUILD}" != "no" && "${OS_NAME}" == "osx" ]]; then
    CXX=clang++ npm ci && break
  else
    npm ci && break
  fi

  if [[ $i == 5 ]]; then
    echo "Npm install failed too many times" >&2
    exit 1
  fi
  echo "Npm install failed $i, trying again..."

  sleep $(( 15 * (i + 1)))
done
# }}}

# package.json
cp package.json{,.bak}

setpath "package" "version" "${RELEASE_VERSION%-insider}"

replace 's|Microsoft Corporation|Blind Coders|' package.json
replace "s|--max-old-space-size=8192|--max-old-space-size=${MAX_OLD_SPACE_SIZE}|" package.json

cp resources/server/manifest.json{,.bak}

if [[ "${VSCODE_QUALITY}" == "insider" ]]; then
  setpath "resources/server/manifest" "name" "Blind Coders - Insiders"
  setpath "resources/server/manifest" "short_name" "Blind Coders - Insiders"
else
  setpath "resources/server/manifest" "name" "Blind Coders"
  setpath "resources/server/manifest" "short_name" "Blind Coders"
fi

# announcements
replace "s|\\[\\/\\* BUILTIN_ANNOUNCEMENTS \\*\\/\\]|$( tr -d '\n' < ../announcements-builtin.json )|" src/vs/workbench/contrib/welcomeGettingStarted/browser/gettingStarted.ts

../undo_telemetry.sh

replace 's|Microsoft Corporation|Blind Coders|' build/lib/electron.ts
replace 's|([0-9]) Microsoft|\1 Blind Coders|' build/lib/electron.ts

if [[ "${OS_NAME}" == "linux" ]]; then
  # microsoft adds their apt repo to sources
  # unless the app name is code-oss
  # as we are renaming the application to blindcoders
  # we need to edit a line in the post install template
  if [[ "${VSCODE_QUALITY}" == "insider" ]]; then
    sed -i "s/code-oss/blindcoders-insiders/" resources/linux/debian/postinst.template
  else
    sed -i "s/code-oss/blindcoders/" resources/linux/debian/postinst.template
  fi

  # fix the packages metadata
  # code.appdata.xml
  sed -i 's|Visual Studio Code|Blind Coders|g' resources/linux/code.appdata.xml
  sed -i 's|https://code.visualstudio.com/docs/setup/linux|https://github.com/SiddhantKoli/blind-coders#download-install|' resources/linux/code.appdata.xml
  sed -i 's|https://code.visualstudio.com/home/home-screenshot-linux-lg.png|https://vscodium.com/img/vscodium.png|' resources/linux/code.appdata.xml
  sed -i 's|https://code.visualstudio.com|https://github.com/SiddhantKoli/blind-coders|' resources/linux/code.appdata.xml

  # control.template
  sed -i 's|Microsoft Corporation <vscode-linux@microsoft.com>|Blind Coders Team https://github.com/SiddhantKoli/blind-coders/graphs/contributors|'  resources/linux/debian/control.template
  sed -i 's|Visual Studio Code|Blind Coders|g' resources/linux/debian/control.template
  sed -i 's|https://code.visualstudio.com/docs/setup/linux|https://github.com/SiddhantKoli/blind-coders#download-install|' resources/linux/debian/control.template
  sed -i 's|https://code.visualstudio.com|https://github.com/SiddhantKoli/blind-coders|' resources/linux/debian/control.template

  # code.spec.template
  sed -i 's|Microsoft Corporation|Blind Coders Team|' resources/linux/rpm/code.spec.template
  sed -i 's|Visual Studio Code Team <vscode-linux@microsoft.com>|Blind Coders Team https://github.com/SiddhantKoli/blind-coders/graphs/contributors|' resources/linux/rpm/code.spec.template
  sed -i 's|Visual Studio Code|Blind Coders|' resources/linux/rpm/code.spec.template
  sed -i 's|https://code.visualstudio.com/docs/setup/linux|https://github.com/SiddhantKoli/blind-coders#download-install|' resources/linux/rpm/code.spec.template
  sed -i 's|https://code.visualstudio.com|https://github.com/SiddhantKoli/blind-coders|' resources/linux/rpm/code.spec.template

  # snapcraft.yaml
  sed -i 's|Visual Studio Code|Blind Coders|' resources/linux/rpm/code.spec.template
elif [[ "${OS_NAME}" == "windows" ]]; then
  # code.iss
  sed -i 's|https://code.visualstudio.com|https://github.com/SiddhantKoli/blind-coders|' build/win32/code.iss
  sed -i 's|Microsoft Corporation|Blind Coders|' build/win32/code.iss
fi

cd ..
