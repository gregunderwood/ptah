#!/usr/bin/env bash

readonly COMFORTABLE_CONTEXT_TOKENS=100000
readonly HEAVY_CONTEXT_TOKENS=150000
readonly HAND_OFF_PROMPT="— hand off and start fresh"
readonly UNREADABLE_CONTEXT_LABEL="ctx ?"
readonly MISSING_JQ_LABEL="ctx ? (needs jq)"
readonly GREEN=$'\033[32m' YELLOW=$'\033[33m' RED=$'\033[31m' DIM=$'\033[2m' RESET=$'\033[0m'
readonly SEPARATOR="${DIM}│${RESET}"
# current_usage is the last request on every Claude Code version; total_input_tokens covers the gap after /compact.
readonly CONTEXT_TOKENS_FILTER='.context_window
  | ((.current_usage // {}) | (.input_tokens // 0) + (.cache_read_input_tokens // 0) + (.cache_creation_input_tokens // 0))
    as $last_request_tokens
  | if $last_request_tokens > 0 then $last_request_tokens else (.total_input_tokens // 0) end'

main() {
  local session_json model_name working_dir context_tokens branch_name
  session_json=$(cat)
  model_name=$(read_session_field "$session_json" '.model.display_name')
  working_dir=$(read_session_field "$session_json" '.workspace.current_dir // .cwd')
  context_tokens=$(read_session_field "$session_json" "$CONTEXT_TOKENS_FILTER")
  branch_name=$(git -C "${working_dir:-.}" branch --show-current 2>/dev/null)
  printf '%s %s %s %s %s\n' "${model_name:-?}" "$SEPARATOR" "${branch_name:-no branch}" "$SEPARATOR" \
    "$(describe_context "$context_tokens")"
}

read_session_field() {
  local session_json=$1 filter=$2
  jq -r "$filter // empty" <<<"$session_json" 2>/dev/null
}

describe_context() {
  local context_tokens=$1
  if ! is_jq_installed; then
    echo "${DIM}${MISSING_JQ_LABEL}${RESET}"
    return
  fi
  if [[ -z "$context_tokens" ]]; then
    echo "${DIM}${UNREADABLE_CONTEXT_LABEL}${RESET}"
    return
  fi
  local label="ctx $((context_tokens / 1000))k"
  if ((context_tokens >= HEAVY_CONTEXT_TOKENS)); then
    echo "${RED}${label}${RESET} ${RED}${HAND_OFF_PROMPT}${RESET}"
  elif ((context_tokens >= COMFORTABLE_CONTEXT_TOKENS)); then
    echo "${YELLOW}${label}${RESET}"
  else
    echo "${GREEN}${label}${RESET}"
  fi
}

is_jq_installed() {
  command -v jq >/dev/null
}

main
