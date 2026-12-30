# Sourced by ptah screenshots and ptah api-examples, after project.sh, console.sh, failure.sh and stack-lock.sh:
# a throwaway copy of the project's app, started and stopped as its ptah config says.
# The caller loads the app's config, and sets TOOL_NAME, SERVER_PORT, WEB_PORT, PULL_REQUEST and WORK_DIR.

readonly STARTUP_ATTEMPTS=240
readonly STARTUP_POLL_SECONDS=1

APP_PROCESS=""
APP_CHECKOUT=""
APP_SIDE=""
SHOULD_SEED_HISTORY=false
APP_CLOCK=""

require_free_port() {
  local port=$1
  if is_port_listening "$port"; then
    fail "something is already listening on port $port. Stop it, or choose other ports for $(describe_app) in ptah.config."
  fi
}

is_port_listening() {
  [[ -n "$(ss -ltnH "sport = :$1")" ]]
}

# The adapter's start command runs in the side's checkout and learns everything it needs from these variables.
app_environment() {
  local checkout=$1 side=$2
  echo PTAH_APP="${PTAH_APP_NAME:-}"
  echo PTAH_SIDE="$side"
  echo PTAH_CHECKOUT="$checkout"
  echo PTAH_PULL_REQUEST="$PULL_REQUEST"
  echo PTAH_SERVER_PORT="$SERVER_PORT"
  echo PTAH_WEB_PORT="$WEB_PORT"
  echo PTAH_WORK_DIR="$WORK_DIR"
  echo PTAH_SEED_HISTORY="$($SHOULD_SEED_HISTORY && echo 1 || echo 0)"
  echo PTAH_CLOCK="$APP_CLOCK"
  echo PTAH_CLOCK_CONFIRMATION="$(clock_confirmation_file "$side")"
}

clock_confirmation_file() {
  local side=$1
  echo "$WORK_DIR/$(describe_app_label "$side")-clock"
}

# Only an app that copies PTAH_CLOCK here is known to use it; one that ignores it writes nothing.
did_app_confirm_clock() {
  local side=$1
  [[ "$(cat "$(clock_confirmation_file "$side")" 2>/dev/null)" == "$APP_CLOCK" ]]
}

# Each app, and each side with and without seeded history or a clock, keeps its own log and browser profile.
describe_app_label() {
  local side=$1
  local label="$side"
  ! has_several_apps || label="$PTAH_APP_NAME-$side"
  ! $SHOULD_SEED_HISTORY || label="$label-history"
  [[ -z "$APP_CLOCK" ]] || label="$label-at-${APP_CLOCK//[^0-9A-Za-z]/-}"
  echo "$label"
}

start_app() {
  local checkout=$1 side=$2 ready_url=$3
  local log_name
  log_name="$(describe_app_label "$side")-app.log"
  say "Starting $(describe_app) for $side, from $(git -C "$checkout" rev-parse --short HEAD), on ports $SERVER_PORT and $WEB_PORT"
  local environment
  mapfile -t environment < <(app_environment "$checkout" "$side")
  [[ -z "$PTAH_APP_STOP" ]] || remember_stack_stop_command "$checkout" "${environment[@]}"
  (cd "$checkout" && exec setsid env "${environment[@]}" bash -c "$PTAH_APP_START") >"$WORK_DIR/$log_name" 2>&1 &
  APP_PROCESS=$!
  APP_CHECKOUT="$checkout"
  APP_SIDE="$side"
  remember_stack_process_group "$APP_PROCESS"
  wait_until_answering "$ready_url" "$APP_PROCESS" "$log_name"
}

wait_until_answering() {
  local url=$1 process=$2 log_name=$3
  local attempt
  for attempt in $(seq 1 "$STARTUP_ATTEMPTS"); do
    kill -0 "$process" 2>/dev/null || fail_with_log "the app exited while starting" "$log_name"
    curl -sf -o /dev/null "$url" && return 0
    sleep "$STARTUP_POLL_SECONDS"
  done
  fail_with_log "$url never answered" "$log_name"
}

stop_app() {
  stop_process_group "$APP_PROCESS"
  APP_PROCESS=""
  wait_until_ports_free || fail "ports $SERVER_PORT and $WEB_PORT are still in use after stopping the app"
  run_app_stop_command
}

wait_until_ports_free() {
  local attempt
  for attempt in $(seq 1 "$STARTUP_ATTEMPTS"); do
    are_ports_free && return 0
    sleep "$STARTUP_POLL_SECONDS"
  done
  return 1
}

are_ports_free() {
  ! is_port_listening "$SERVER_PORT" && ! is_port_listening "$WEB_PORT"
}

# Run as each app stops, so the next app for the same side, such as one with seeded history, starts clean.
run_app_stop_command() {
  local side="$APP_SIDE"
  APP_SIDE=""
  [[ -n "$PTAH_APP_STOP" && -n "$side" ]] || return 0
  local environment
  mapfile -t environment < <(app_environment "$APP_CHECKOUT" "$side")
  (cd "$APP_CHECKOUT" && env "${environment[@]}" bash -c "$PTAH_APP_STOP") >>"$WORK_DIR/stop.log" 2>&1 ||
    echo "$TOOL_NAME: the app's stop command failed for $side; see what it left behind." >&2
  forget_stack_stop_command
}

tear_down_app() {
  stop_process_group "$APP_PROCESS"
  run_app_stop_command
  warn_if_still_listening "$SERVER_PORT"
  warn_if_still_listening "$WEB_PORT"
}

warn_if_still_listening() {
  local port=$1
  if is_port_listening "$port"; then
    echo "$TOOL_NAME: something still listens on port $port after tear-down; stop it by hand." >&2
  fi
}
