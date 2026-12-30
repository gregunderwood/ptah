#!/usr/bin/env bash
# docker/smoke-test.sh <image>
# Runs an image through the launcher and checks what every capture needs: ptah itself, both names of the browser, video, fonts, and files owned by the caller.

set -euo pipefail

readonly USAGE="Usage: docker/smoke-test.sh <image>"
readonly REPOSITORY_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
readonly LAUNCHER="$REPOSITORY_ROOT/docker/launcher.sh"
readonly TOOLS_IN_IMAGE="/usr/local/lib/node_modules/ptah"
readonly SMALLEST_REAL_SCREENSHOT_BYTES=2000

export PTAH_IMAGE="${1:?$USAGE}"
export PTAH_HOME_VOLUME="ptah-smoke-test-home-$$"
WORK_DIR=""

main() {
  WORK_DIR="$(mktemp -d)"
  trap tear_down EXIT
  cd "$WORK_DIR"
  check "ptah reports the checkout's version" reports_own_version
  check "the image's launcher is the checkout's" carries_launcher
  check "google-chrome takes a screenshot" takes_screenshot
  check "Playwright's chrome channel starts and plays H.264" starts_playwright_channel
  check "ffmpeg encodes a video that ffprobe reads" encodes_video
  check "colour emoji are drawn from the image's font" has_emoji_font
  check "gh, aws, uv, ssh, flock, script and ss run" has_command_line_tools
  check "the home volume keeps a file between containers" keeps_home
  check "the calling user has a name, as ssh needs" names_calling_user
  check "every file written belongs to the caller" owns_every_file
}

check() {
  local description=$1 run_check=$2
  if ! "$run_check"; then
    echo "not ok: $description" >&2
    exit 1
  fi
  echo "ok: $description"
}

reports_own_version() {
  local package_version
  package_version="$(sed -n 's/^  "version": "\(.*\)",$/\1/p' "$REPOSITORY_ROOT/package.json")"
  [[ "$("$LAUNCHER" --version)" == "$package_version" ]]
}

carries_launcher() {
  docker run --rm "$PTAH_IMAGE" cat /ptah/launcher | cmp - "$LAUNCHER"
}

takes_screenshot() {
  echo '<!doctype html><meta charset="utf-8"><h1>Smoke test 🌱</h1>' >page.html
  "$LAUNCHER" run node "$TOOLS_IN_IMAGE/tools/lib/full-page-screenshot.mjs" \
    desktop "file://$WORK_DIR/page.html" page.png /tmp/chrome-profile 2>chrome.log || {
    cat chrome.log >&2
    return 1
  }
  [[ "$(wc -c <page.png)" -gt $SMALLEST_REAL_SCREENSHOT_BYTES ]]
}

starts_playwright_channel() {
  "$LAUNCHER" run node --input-type=module --eval "
    import playwright from '$TOOLS_IN_IMAGE/node_modules/playwright-core/index.js';
    const browser = await playwright.chromium.launch({ channel: 'chrome' });
    const page = await browser.newPage();
    const support = await page.evaluate(() =>
      document.createElement('video').canPlayType('video/mp4; codecs=\"avc1.42E01E\"'),
    );
    await browser.close();
    if (support !== 'probably') throw new Error('H.264 support: ' + support);
  "
}

encodes_video() {
  "$LAUNCHER" run ffmpeg -v error -f lavfi -i testsrc2=size=320x240:rate=30:duration=1 \
    -c:v libx264 -pix_fmt yuv420p clip.mp4 &&
    [[ "$("$LAUNCHER" run ffprobe -v error -show_entries stream=codec_name -of csv=p=0 clip.mp4)" == h264 ]]
}

has_emoji_font() {
  "$LAUNCHER" run fc-match emoji | grep -q NotoColorEmoji
}

has_command_line_tools() {
  "$LAUNCHER" run bash -c \
    '{ gh --version && aws --version && uv --version && ssh -V && flock --version && script --version && ss --version; } >/dev/null 2>&1'
}

keeps_home() {
  "$LAUNCHER" run bash -c 'echo kept >~/kept' && [[ "$("$LAUNCHER" run bash -c 'cat ~/kept')" == kept ]]
}

names_calling_user() {
  [[ "$("$LAUNCHER" run whoami)" == ptah ]]
}

owns_every_file() {
  [[ -z "$(find "$WORK_DIR" ! -user "$(id -u)")" ]]
}

tear_down() {
  docker volume rm --force "$PTAH_HOME_VOLUME" >/dev/null
  rm -rf "$WORK_DIR"
}

main
