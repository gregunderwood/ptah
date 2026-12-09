import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import {
  describeShellVariables,
  loadProjectConfig,
  resolveMediaPrefix,
} from './project-config.mjs';

const USAGE = `Usage:
  ptah config check   say whether this project's ptah.config is valid
  ptah config show    print the config with its defaults filled in, as JSON
  ptah config shell [--app <name>]
                      print the config as shell variables, for the shell tools to eval,
                      with the named app's, or the default app's, start command, ports and walkthroughs`;

const COMMANDS = {
  check: reportValidConfig,
  show: printConfig,
  shell: printShellVariables,
};

function reportValidConfig(config) {
  console.log(
    `${config.name}'s ptah config is valid. PR media goes under ${resolveMediaPrefix(config)}/<pr>/ in the ${config.media.stackName} stack.`,
  );
}

function printConfig(config) {
  console.log(JSON.stringify(config, null, 2));
}

function printShellVariables(config, options) {
  console.log(describeShellVariables(config, options.app));
}

function parseCommandLine(commandLine) {
  const [commandName, ...commandArguments] = commandLine;
  const command = COMMANDS[commandName];
  if (!command) throw new Error(USAGE);
  const { values, positionals } = parseArgs({
    args: commandArguments,
    options: { app: { type: 'string' } },
    allowPositionals: true,
  });
  const isAppOutOfPlace = values.app !== undefined && commandName !== 'shell';
  if (positionals.length > 0 || isAppOutOfPlace) throw new Error(USAGE);
  return { command, options: values };
}

async function main() {
  const { command, options } = parseCommandLine(process.argv.slice(2));
  command(await loadProjectConfig(), options);
}

function isRunAsScript() {
  return import.meta.url === pathToFileURL(process.argv[1] ?? '').href;
}

if (isRunAsScript()) {
  main().catch((error) => {
    console.error(`ptah config: ${error.message}`);
    process.exit(1);
  });
}
