#!/usr/bin/env bash
# fixture/stand-ins/kill-a-capture.sh [ptah]
# Kills ptah screenshots while the app it started runs a container, and says whether that container was removed. Needs docker.
set -euo pipefail

readonly FIXTURE_DIR="$(cd "$(dirname "$0")/.." && pwd)"
readonly PTAH="$(realpath "${1:-$FIXTURE_DIR/../bin/ptah}")"
readonly WORK_DIR="$(mktemp -d -t killed-capture.XXXXXX)"
readonly PROJECT_DIR="$WORK_DIR/project"
readonly CONTAINER="ptah-killed-capture-$$"
readonly CONTAINER_IMAGE="alpine:3"
readonly APP_SECONDS=300
readonly START_ATTEMPTS=30
readonly CLEAR_UP_SECONDS=5

main() {
  trap clean_up EXIT
  make_project_repository
  kill_capture_once_its_container_runs
  sleep "$CLEAR_UP_SECONDS"
  if is_container_running; then
    echo "The container is still there"
  else
    echo "The container is gone"
  fi
}

make_project_repository() {
  mkdir "$PROJECT_DIR"
  (cd "$FIXTURE_DIR" && cp -r showcase stand-ins "$PROJECT_DIR/")
  write_config_with_container_app
  git -C "$PROJECT_DIR" init --quiet
  git -C "$PROJECT_DIR" add .
  git -C "$PROJECT_DIR" -c user.name=Fixture -c user.email=fixture@users.noreply.github.com \
    commit --quiet --no-gpg-sign -m "An app that runs a container"
}

# Its web never answers, so the run is killed while it still waits for the app.
write_config_with_container_app() {
  START="docker run --detach --rm --name $CONTAINER $CONTAINER_IMAGE sleep $APP_SECONDS && exec sleep $APP_SECONDS" \
    STOP="docker rm --force $CONTAINER" \
    node -e '
      const config = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"));
      Object.assign(config.app, { start: process.env.START, stop: process.env.STOP });
      console.log(JSON.stringify(config, null, 2));' "$FIXTURE_DIR/ptah.config.json" >"$PROJECT_DIR/ptah.config.json"
}

kill_capture_once_its_container_runs() {
  cd "$PROJECT_DIR"
  PTAH_PROJECT_ROOT="$PROJECT_DIR" PATH="$PROJECT_DIR/stand-ins:$PATH" \
    "$PTAH" screenshots --after-only 1 notes &
  local capture=$!
  wait_until_container_runs
  echo "Killing the run"
  kill -KILL "$capture"
  wait "$capture" 2>/dev/null || true
}

wait_until_container_runs() {
  local attempt
  for attempt in $(seq 1 "$START_ATTEMPTS"); do
    ! is_container_running || return 0
    sleep 1
  done
  echo "The container never started" >&2
  exit 1
}

is_container_running() {
  [[ -n "$(docker ps --quiet --filter "name=^$CONTAINER\$")" ]]
}

clean_up() {
  docker rm --force "$CONTAINER" >/dev/null 2>&1 || true
  rm -rf "$WORK_DIR"
}

main "$@"
