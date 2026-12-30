import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const COMMAND_ENTRY = /^ {2}\[([a-z][a-z-]*)\]=/gm;
const DISPLAY_NAME_LINE = /^\s*(?:-\s+)?name:/;
const NAME_START = String.raw`(?<![\w.@-])`;
const NAME_END = String.raw`(?![\w-])`;
const REPOSITORY = String.raw`[\w.-]+/ptah${NAME_END}`;

const FETCHES_BY_PACKAGE_RUNNER = new RegExp(
  String.raw`\b(?:npx|pnpx|bunx|(?:npm|pnpm|yarn|bun)\s(?:[^;&|]*\s)?(?:install|i|add|exec|x|dlx))\s[^;&|]*${NAME_START}ptah${NAME_END}`,
);
const FETCHES_BY_PLUGIN_OR_CLONE = new RegExp(
  String.raw`\b(?:plugin\s+(?:install|marketplace\s+add)|clone)\s[^;&|]*${NAME_START}ptah${NAME_END}`,
);
const NAMES_GIT_PACKAGE = new RegExp(
  String.raw`(?:\bgithub:|\bgit\+\w+:[^\s"']*[/:])${REPOSITORY}`,
);
const CHECKS_OUT_OR_CALLS = new RegExp(
  String.raw`(?:^|[\s{,-])(?:uses|repository):\s*["']?${REPOSITORY}`,
);

// The commands come from the package's own list, so one ptah adds is covered without a change here.
export function readPtahCommands(packageRoot) {
  const entryPoint = readFileSync(join(packageRoot, 'bin/ptah'), 'utf8');
  return [...entryPoint.matchAll(COMMAND_ENTRY)].map(([, command]) => command);
}

export function buildPtahUseCheck(ptahCommands) {
  const runsCommand = new RegExp(
    String.raw`${NAME_START}ptah["']?\s+(?:${ptahCommands.join('|')}|--version)${NAME_END}`,
  );
  const uses = [
    runsCommand,
    FETCHES_BY_PACKAGE_RUNNER,
    FETCHES_BY_PLUGIN_OR_CLONE,
    NAMES_GIT_PACKAGE,
    CHECKS_OUT_OR_CALLS,
  ];
  return (line) =>
    !DISPLAY_NAME_LINE.test(line) && uses.some((use) => use.test(line));
}
