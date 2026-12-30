#!/usr/bin/env bash
# ptah media-deploy
# Creates or updates the S3 bucket that holds PR media and demos, named by the project's ptah config, then prints where it is.
# When and how to use it: the ptah README.

set -euo pipefail

readonly TOOLS_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
source "$TOOLS_ROOT/tools/lib/project.sh"
readonly TEMPLATE="$TOOLS_ROOT/tools/pr-media/stack.yml"

source "$TOOLS_ROOT/tools/lib/console.sh"
source "$TOOLS_ROOT/tools/lib/pull-request-media.sh"

main() {
  [[ $# -eq 0 ]] || {
    echo "Usage: ptah media-deploy   (signed in with aws login, AWS_PROFILE set if needed)" >&2
    exit 2
  }
  deploy_stack
  show_outputs
}

deploy_stack() {
  say "Deploying $MEDIA_STACK_NAME to $MEDIA_STACK_REGION"
  aws cloudformation deploy \
    --region "$MEDIA_STACK_REGION" \
    --stack-name "$MEDIA_STACK_NAME" \
    --template-file "$TEMPLATE" \
    --capabilities CAPABILITY_IAM \
    --parameter-overrides "RetentionDays=$MEDIA_RETENTION_DAYS" "MediaRoot=$(media_root)" "DemoRoot=$(demo_root)" \
    --no-fail-on-empty-changeset
}

show_outputs() {
  say "Where the media goes"
  aws cloudformation describe-stacks \
    --region "$MEDIA_STACK_REGION" \
    --stack-name "$MEDIA_STACK_NAME" \
    --query "Stacks[0].Outputs[].[OutputKey, OutputValue]" \
    --output text | sed 's/^/  /'
}

main "$@"
