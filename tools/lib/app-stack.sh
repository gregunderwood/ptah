# Sourced by ptah screenshots and ptah api-examples, after project.sh, console.sh, failure.sh and stack-lock.sh:
# a throwaway copy of the project's app, started and stopped as its ptah config says.
# The caller loads the app's config, and sets TOOLS_ROOT, TOOL_NAME, SERVER_PORT, WEB_PORT, PULL_REQUEST and WORK_DIR.

readonly STARTUP_SECONDS_AT_MOST="${SHOWCASE_START_WAIT:-240}"
readonly STARTUP_POLL_SECONDS=1
readonly ONE_ANSWER_SECONDS_AT_MOST=30
# curl takes 0 seconds to mean no limit at all.
readonly ONE_ANSWER_SECONDS_AT_LEAST=1
readonly CURL_CANNOT_CONNECT=7
readonly CURL_TIMED_OUT=28
readonly PORTS_FREE_ATTEMPTS=240
readonly PORTS_FREE_POLL_SECONDS=1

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
  local checkout=$1 side=$2
  local ready_urls=("${@:3}")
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
  local deadline=$((SECONDS + STARTUP_SECONDS_AT_MOST))
  local ready_url
  for ready_url in "${ready_urls[@]}"; do
    wait_until_answering "$ready_url" "$deadline" "$APP_PROCESS" "$log_name"
  done
}

web_ready_url() {
  echo "http://localhost:$WEB_PORT$PTAH_APP_READY_PATH"
}

# An app can answer API requests while it is still setting itself up, and starts its web last.
list_api_ready_urls() {
  local checkout=$1
  echo "http://127.0.0.1:$SERVER_PORT$PTAH_APP_API_READY_PATH"
  ! does_app_serve_pages "$checkout" || web_ready_url
}

# The side's own config is asked, since the change under review may be the one that gives the app its web.
# A base whose config cannot be read, such as one from before the project had it, is taken to be like head.
does_app_serve_pages() {
  local checkout=$1 web_port
  [[ -n "$PTAH_SCREENSHOTS_WEB_PORT" ]] || return 1
  web_port="$(read_screenshots_web_port "$checkout")" || return 0
  [[ -n "$web_port" ]]
}

read_screenshots_web_port() {
  local checkout=$1 settings
  settings="$(PTAH_PROJECT_ROOT="$checkout" node "$TOOLS_ROOT/tools/config/config-command.mjs" shell ${PTAH_APP_NAME:+--app "$PTAH_APP_NAME"} 2>/dev/null)" ||
    return 1
  (eval "$settings" && echo "$PTAH_SCREENSHOTS_WEB_PORT")
}

wait_until_answering() {
  local url=$1 deadline=$2 process=$3 log_name=$4
  local last_answer
  while true; do
    kill -0 "$process" 2>/dev/null || fail_with_log "the app exited while starting" "$log_name"
    last_answer="$(ask_for_page "$url" $((deadline - SECONDS)))" && return 0
    ((SECONDS < deadline)) || break
    sleep "$STARTUP_POLL_SECONDS"
  done
  fail_with_log "$url was not ready $STARTUP_SECONDS_AT_MOST s after the app was started: $last_answer. $(name_ready_setting "$url")" "$log_name"
}

# Says what came back, and fails unless it was a page. The time limit is for an app that accepts a connection and never replies.
ask_for_page() {
  local url=$1 seconds_left=$2
  local seconds_at_most=$seconds_left
  ((seconds_at_most <= ONE_ANSWER_SECONDS_AT_MOST)) || seconds_at_most=$ONE_ANSWER_SECONDS_AT_MOST
  ((seconds_at_most >= ONE_ANSWER_SECONDS_AT_LEAST)) || seconds_at_most=$ONE_ANSWER_SECONDS_AT_LEAST
  local http_status curl_status=0
  http_status="$(curl -s -o /dev/null -w '%{http_code}' --max-time "$seconds_at_most" "$url")" || curl_status=$?
  case "$curl_status" in
    0) echo "it answered $http_status" && ((http_status < 400)) ;;
    "$CURL_CANNOT_CONNECT") echo "nothing was listening there" && return 1 ;;
    "$CURL_TIMED_OUT") echo "it accepted the connection and sent no answer" && return 1 ;;
    *) echo "curl failed with exit code $curl_status" && return 1 ;;
  esac
}

name_ready_setting() {
  local url=$1
  if [[ "$url" == "$(web_ready_url)" ]]; then
    echo "The app's readyPath in ptah.config names this page on its web, which has to answer before anything is captured"
  else
    echo "The app's apiReadyPath in ptah.config names this address on its server"
  fi
}

stop_app() {
  stop_process_group "$APP_PROCESS"
  APP_PROCESS=""
  wait_until_ports_free || fail "ports $SERVER_PORT and $WEB_PORT are still in use after stopping the app"
  run_app_stop_command
}

wait_until_ports_free() {
  local attempt
  for attempt in $(seq 1 "$PORTS_FREE_ATTEMPTS"); do
    are_ports_free && return 0
    sleep "$PORTS_FREE_POLL_SECONDS"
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
