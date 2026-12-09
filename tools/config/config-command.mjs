import { pathToFileURL } from 'node:url';
import {
  describeShellVariables,
  loadProjectConfig,
  resolveMediaPrefix,
} from './project-config.mjs';

const USAGE = `Usage:
  ptah config check   say whether this project's ptah.config is valid
  ptah config show    print the config with its defaults filled in, as JSON
  ptah config shell   print the config as shell variables, for the shell tools to eval`;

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

function printShellVariables(config) {
  console.log(describeShellVariables(config));
}

async function main() {
  const command = COMMANDS[process.argv[2]];
  if (!command || process.argv.length !== 3) throw new Error(USAGE);
  command(await loadProjectConfig());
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
