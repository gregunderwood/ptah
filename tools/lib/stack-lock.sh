# Sourced by the capture tools, after console.sh and failure.sh: one run at a time on each throwaway stack.
# The caller sets PROJECT_ROOT and TOOL_NAME, and PULL_REQUEST when it captures for a PR; locks are kept per project, by PTAH_PROJECT_NAME.

readonly STACK_LOCK_TOOLS_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
readonly DEFAULT_STACK_LOCK_WAIT_SECONDS=2700
readonly STACK_LOCK_OWNER_POLL_SECONDS=0.2
readonly STACK_HOLDER_NAME_RETRY_SECONDS=0.2
readonly STACK_HOLDER_NAME_ATTEMPTS=10
readonly EMPTY_LEFTOVER_FIELD="-"
# The project, its app, the checkout and the command, before the variables.
readonly STOP_COMMAND_FIELDS_AT_LEAST=4
readonly APP_VARIABLE='^PTAH_[A-Z_]+='
readonly PROCESS_GROUP_STOP_ATTEMPTS=20
readonly PROCESS_GROUP_STOP_POLL_SECONDS=0.5

take_stack_lock() {
  local stack=$1
  if is_stack_lock_held_by_caller "$stack"; then
    return 0
  fi
  local lock_file
  lock_file="$(stack_lock_dir)/$stack.lock"
  require_private_stack_dir
  local lock_descriptor
  exec {lock_descriptor}>>"$lock_file"
  wait_for_stack_lock "$stack" "$lock_file" "$lock_descriptor"
  describe_this_run >"$lock_file"
  local leftovers_file
  leftovers_file="$(stack_lock_dir)/$stack.leftovers"
  clear_stack_leftovers "$leftovers_file"
  start_leftovers_list "$leftovers_file"
  hand_stack_lock_to_watcher "$lock_file" "$lock_descriptor"
  export PTAH_HELD_STACK_LOCKS="${PTAH_HELD_STACK_LOCKS:-} $stack"
}

# A nested tool, such as the project's recorder under ptah video, runs inside its caller's turn.
is_stack_lock_held_by_caller() {
  [[ " ${PTAH_HELD_STACK_LOCKS:-} " == *" $1 "* ]]
}

stack_lock_dir() {
  echo "$(private_runtime_dir)/${PTAH_PROJECT_NAME:-ptah}"
}

private_runtime_dir() {
  if [[ -n "${XDG_RUNTIME_DIR:-}" && -d "$XDG_RUNTIME_DIR" ]]; then
    echo "$XDG_RUNTIME_DIR"
  else
    echo "/tmp/ptah-$UID"
  fi
}

# What a killed run left is cleared up from a file here, so nobody else may be able to write one.
require_private_stack_dir() {
  local dir
  for dir in "$(private_runtime_dir)" "$(stack_lock_dir)"; do
    mkdir -m 700 "$dir" 2>/dev/null || true
    is_own_dir "$dir" || fail "$dir is not a folder of yours, so what it says a killed run left cannot be trusted. Remove it, or set XDG_RUNTIME_DIR to a folder of your own."
    chmod 700 "$dir"
  done
}

is_own_dir() {
  [[ -d "$1" && ! -L "$1" && -O "$1" ]]
}

wait_for_stack_lock() {
  local stack=$1 lock_file=$2 lock_descriptor=$3
  flock --nonblock "$lock_descriptor" && return 0
  local wait_seconds="${SHOWCASE_LOCK_WAIT:-$DEFAULT_STACK_LOCK_WAIT_SECONDS}"
  echo "$TOOL_NAME: waiting for the $stack stack: $(read_stack_holder "$lock_file")" >&2
  flock --wait "$wait_seconds" "$lock_descriptor" ||
    fail "the $stack stack is still held after ${wait_seconds} s (SHOWCASE_LOCK_WAIT), by $(read_stack_holder "$lock_file"). Try again once it finishes, or stop that run if it hung."
  echo "$TOOL_NAME: the $stack stack is free, starting" >&2
}

# A run that has just taken the stack may not have written its name yet.
read_stack_holder() {
  local lock_file=$1
  local attempt holder
  for attempt in $(seq 1 "$STACK_HOLDER_NAME_ATTEMPTS"); do
    holder="$(cat "$lock_file" 2>/dev/null)"
    [[ -z "$holder" ]] || break
    sleep "$STACK_HOLDER_NAME_RETRY_SECONDS"
  done
  echo "${holder:-a run that has not said who it is}"
}

describe_this_run() {
  local worktree
  worktree="$(basename "$PROJECT_ROOT")"
  if [[ "${PULL_REQUEST:-}" =~ ^[0-9]+$ ]]; then
    echo "PR #$PULL_REQUEST in $worktree"
  else
    echo "$TOOL_NAME in $worktree"
  fi
}

# Servers and databases a run starts outlive it, so the watcher stops them if it dies before its tear-down.
start_leftovers_list() {
  export PTAH_STACK_LEFTOVERS=$1
  : >"$PTAH_STACK_LEFTOVERS"
}

remember_stack_process_group() {
  remember_stack_leftover process-group "$1"
}

remember_stack_database() {
  local container=$1 user=$2 database=$3
  remember_stack_leftover database "$container" "$user" "$database"
}

# Kept as fields, never as a command line: the app's stop command itself is read again from the project's config.
# The command is written down only so that one that cannot be run can be named.
remember_stack_stop_command() {
  local checkout=$1
  local environment=("${@:2}")
  local fields=() field
  for field in "${PTAH_PROJECT_ROOT:-$checkout}" "${PTAH_APP_NAME:-}" "$checkout" "$PTAH_APP_STOP" "${environment[@]}"; do
    fields+=("$(encode_leftover_field "$field")")
  done
  remember_stack_leftover stop-command "${fields[*]}"
}

encode_leftover_field() {
  if [[ -n "$1" ]]; then printf '%s' "$1" | base64 -w0; else echo "$EMPTY_LEFTOVER_FIELD"; fi
}

decode_leftover_field() {
  [[ "$1" == "$EMPTY_LEFTOVER_FIELD" ]] || base64 -d <<<"$1"
}

# Run by the tool itself, so nothing runs it again once the app has stopped.
forget_stack_stop_command() {
  [[ -n "${PTAH_STACK_LEFTOVERS:-}" ]] || return 0
  sed -i '/^stop-command /d' "$PTAH_STACK_LEFTOVERS"
}

remember_stack_leftover() {
  [[ -n "${PTAH_STACK_LEFTOVERS:-}" ]] || return 0
  echo "$*" >>"$PTAH_STACK_LEFTOVERS"
}

# A tear-down that has stopped and dropped everything itself leaves the watcher nothing to do.
forget_stack_leftovers() {
  [[ -n "${PTAH_STACK_LEFTOVERS:-}" ]] || return 0
  : >"$PTAH_STACK_LEFTOVERS"
}

# Only the watcher keeps the lock open, so the servers this run starts never inherit it,
# and the lock drops as soon as this run ends, however it ends, once what it left behind is stopped.
hand_stack_lock_to_watcher() {
  local lock_file=$1 lock_descriptor=$2
  local owner=$$
  (
    # A signal to the run's whole process group must not free the stack before the run's tear-down ends.
    trap '' TERM HUP
    while kill -0 "$owner" 2>/dev/null; do
      sleep "$STACK_LOCK_OWNER_POLL_SECONDS"
    done
    clear_stack_leftovers "$PTAH_STACK_LEFTOVERS"
    : >"$lock_file"
  ) </dev/null >/dev/null 2>&1 &
  exec {lock_descriptor}>&-
}

# Run by the watcher, and by the next holder in case the watcher was killed along with its run.
# The watcher has nobody to tell of a stop command that failed, so it stays listed for the next holder to try and to name.
clear_stack_leftovers() {
  local leftovers_file=$1
  [[ -s "$leftovers_file" ]] || return 0
  if [[ -L "$leftovers_file" || ! -O "$leftovers_file" ]]; then
    fail "$leftovers_file is not a file of yours, so what it says a killed run left cannot be trusted. Remove it."
  fi
  local failed_stop_commands=()
  stop_leftover_process_groups "$leftovers_file"
  run_leftover_stop_commands "$leftovers_file"
  drop_leftover_databases "$leftovers_file"
  printf '%s\n' "${failed_stop_commands[@]}" | sed '/^$/d' >"$leftovers_file"
}

# Servers before the rest, so no connection holds a database open while it is dropped.
stop_leftover_process_groups() {
  local leftovers_file=$1
  local kind process_group
  while read -r kind process_group; do
    if [[ "$kind" == process-group ]]; then
      stop_process_group "$process_group"
    fi
  done <"$leftovers_file"
}

run_leftover_stop_commands() {
  local leftovers_file=$1
  local kind fields
  while read -r kind fields <&3; do
    [[ "$kind" == stop-command ]] || continue
    # shellcheck disable=SC2086
    run_leftover_stop_command $fields </dev/null 3<&- || failed_stop_commands+=("$kind $fields")
  done 3<"$leftovers_file"
}

run_leftover_stop_command() {
  local decoded=() field decoded_field
  for field in "$@"; do
    decoded_field="$(decode_leftover_field "$field" 2>/dev/null)" || break
    decoded+=("$decoded_field")
  done
  if [[ $# -lt $STOP_COMMAND_FIELDS_AT_LEAST || ${#decoded[@]} -ne $# ]]; then
    echo "${TOOL_NAME:-ptah}: ignored a stop command left by a killed run, since it was not written by ptah" >&2
    return 0
  fi
  local project_root="${decoded[0]}" app_name="${decoded[1]}" checkout="${decoded[2]}" recorded_command="${decoded[3]}"
  local environment=("${decoded[@]:4}")
  local stop_command
  if stop_command="$(read_app_stop_command "$project_root" "$app_name")" &&
    are_app_variables "${environment[@]}" &&
    (cd "$checkout" && env "PTAH_PROJECT_ROOT=$project_root" "${environment[@]}" bash -c "$stop_command"); then
    return 0
  fi
  echo "${TOOL_NAME:-ptah}: a run that was killed may have left something running. Its app's stop command could not be run in $checkout; run it by hand: $(describe_command_to_paste "$recorded_command" "${environment[@]}")" >&2
  return 1
}

describe_command_to_paste() {
  local command=$1
  local assignment assignments=()
  for assignment in "${@:2}"; do
    ! are_app_variables "$assignment" || assignments+=("${assignment%%=*}=$(quote_for_shell "${assignment#*=}")")
  done
  echo "${assignments[*]}${assignments[*]:+ }bash -c $(quote_for_shell "$command")"
}

quote_for_shell() {
  echo "${1@Q}"
}

read_app_stop_command() {
  local project_root=$1 app_name=$2
  local settings
  settings="$(PTAH_PROJECT_ROOT="$project_root" node "$STACK_LOCK_TOOLS_ROOT/tools/config/config-command.mjs" shell ${app_name:+--app "$app_name"})" ||
    return 1
  (eval "$settings" && echo "$PTAH_APP_STOP")
}

are_app_variables() {
  local assignment
  for assignment in "$@"; do
    [[ "$assignment" =~ $APP_VARIABLE ]] || return 1
  done
}

drop_leftover_databases() {
  local leftovers_file=$1
  local kind container user database
  while read -r kind container user database; do
    if [[ "$kind" == database ]]; then
      drop_leftover_database "$container" "$user" "$database"
    fi
  done <"$leftovers_file"
}

drop_leftover_database() {
  local container=$1 user=$2 database=$3
  docker exec "$container" dropdb -U "$user" --if-exists --force "$database" || true
}

stop_process_group() {
  local process=$1
  [[ -n "$process" ]] || return 0
  kill -TERM -- "-$process" 2>/dev/null || return 0
  local attempt
  for attempt in $(seq 1 "$PROCESS_GROUP_STOP_ATTEMPTS"); do
    kill -0 -- "-$process" 2>/dev/null || return 0
    sleep "$PROCESS_GROUP_STOP_POLL_SECONDS"
  done
  kill -KILL -- "-$process" 2>/dev/null || true
}
