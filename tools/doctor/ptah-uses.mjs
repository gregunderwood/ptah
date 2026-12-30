import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const COMMAND_ENTRY = /^ {2}\[([a-z][a-z-]*)\]=/gm;
const DISPLAY_NAME_LINE = /^\s*(?:-\s+)?name:/;
const NAME_START = String.raw`(?<![\w.@-])`;
const NAME_END = String.raw`(?![\w-])`;
const REPOSITORY = String.raw`[\w.-]+/ptah${NAME_END}`;

const LONG_PLACE_OPTIONS =
  '--registry|--prefix|--cache|--dir|--cwd|--filter|--workspace';
const VALUE_OPTIONS = String.raw`(?:-p|--package|${LONG_PLACE_OPTIONS}|-[Cw])`;
const OPTIONS = String.raw`(?:(?:${VALUE_OPTIONS}\s+[^-\s]\S*|-\S*)\s+)*`;
const PACKAGE_ALIAS = String.raw`(?:@?\w[\w./-]*@)`;
const REPOSITORY_OWNER = String.raw`(?:(?:git|ssh|https?|git\+\w+)://[^\s"']*/|git@[^\s"']*[:/]|\w[\w.-]*/)`;
const PTAH_SOURCE = String.raw`(?:(?:${PACKAGE_ALIAS}npm:)?ptah|${PACKAGE_ALIAS}?${REPOSITORY_OWNER}ptah(?:\.git)?)`;
const PTAH_PACKAGE = String.raw`(?<!(?:${LONG_PLACE_OPTIONS}|\s-[Cw])\s+)["']?${PTAH_SOURCE}(?:[@#][^\s"';&|)]+)?(?=["'\s;&|)]|$)`;
const PACKAGE_RUNNER = String.raw`(?:npx|pnpx|bunx|npm\s+${OPTIONS}(?:exec|x)|(?:pnpm|yarn)\s+${OPTIONS}(?:dlx|exec)|bun\s+x)`;
const PACKAGE_INSTALLER = String.raw`(?:npm|pnpm|yarn|bun)\s+${OPTIONS}(?:global\s+)?(?:install|i|add)`;

const FETCHES_BY_PACKAGE_RUNNER = new RegExp(
  String.raw`\b${PACKAGE_RUNNER}\s+${OPTIONS}(?:--package=)?${PTAH_PACKAGE}`,
);
const FETCHES_BY_PACKAGE_INSTALLER = new RegExp(
  String.raw`\b${PACKAGE_INSTALLER}\s(?:[^;&|]*\s)?${PTAH_PACKAGE}`,
);
const FETCHES_BY_PLUGIN_OR_CLONE = new RegExp(
  String.raw`\b(?:plugin\s+(?:install|marketplace\s+add)|clone|submodule\s+(?:[^;&|]*\s)?add)\s[^;&|]*${NAME_START}ptah${NAME_END}`,
);
const DOWNLOADS_RELEASE = new RegExp(
  String.raw`[/:]${REPOSITORY}/(?:archive|tarball|zipball|tar\.gz|zip|releases/download)\b`,
);
const RUNS_AS_COMMAND =
  /(?:\brun:\s*["']?|&&|\|\||;|\$\(|\bdo\s|\bthen\s)\s*["']?(?:[^\s"']*\/)?ptah(?=["'\s;&|)]|$)/;
const RUNS_WITH_OPTION_OR_VARIABLE =
  /^\s*(?:-\s+)?["']?(?:[^\s"']*\/)?ptah["']?\s+(?:-|["']?\$)/;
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
    String.raw`${NAME_START}ptah["']?\s+(?:${ptahCommands.join('|')})${NAME_END}`,
  );
  const uses = [
    runsCommand,
    RUNS_AS_COMMAND,
    RUNS_WITH_OPTION_OR_VARIABLE,
    FETCHES_BY_PACKAGE_RUNNER,
    FETCHES_BY_PACKAGE_INSTALLER,
    DOWNLOADS_RELEASE,
    FETCHES_BY_PLUGIN_OR_CLONE,
    NAMES_GIT_PACKAGE,
    CHECKS_OUT_OR_CALLS,
  ];
  return (line) =>
    !DISPLAY_NAME_LINE.test(line) && uses.some((use) => use.test(line));
}
