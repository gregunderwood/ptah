# Sourced by project.sh: how a tool names the app it loaded with load_app_config.

# A project with one app says "the app", as it always has; one with several names the app.
describe_app() {
  if has_several_apps; then
    echo "the $PTAH_APP_NAME app"
  else
    echo "the app"
  fi
}

has_several_apps() {
  [[ "${PTAH_APP_NAMES:-}" == *" "* ]]
}

# " on the admin app" in a project with several apps, and nothing in a project with one.
describe_on_app() {
  ! has_several_apps || echo " on $(describe_app)"
}
