import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { isDeepStrictEqual } from 'node:util';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const USAGE = `Usage:
  ptah statusline install   put ptah's status line in ~/.claude and register it in ~/.claude/settings.json`;

const STATUS_LINE_SOURCE = fileURLToPath(
  new URL('./statusline.sh', import.meta.url),
);
const INSTALLED_SCRIPT_RELATIVE_PATH = join('ptah', 'statusline.sh');
const STATUS_LINE_COMMAND = `~/.claude/${INSTALLED_SCRIPT_RELATIVE_PATH}`;
const PTAH_STATUS_LINE = { type: 'command', command: STATUS_LINE_COMMAND };
const DEFAULT_STATUS_LINE_OPTIONS = { padding: 0 };
const JSON_INDENT = 2;
const EXECUTABLE_MODE = 0o755;
const DEFAULT_SETTINGS_MODE = 0o644;
const FILE_PERMISSION_BITS = 0o777;

function installStatusLine(claudeDir) {
  const settingsPath = join(claudeDir, 'settings.json');
  const settings = readSettings(settingsPath);
  const previousSetting = settings.statusLine;
  const isScriptChanged = copyScript(
    join(claudeDir, INSTALLED_SCRIPT_RELATIVE_PATH),
  );
  const statusLineSetting = buildStatusLineSetting(previousSetting);
  const isSettingChanged = !isDeepStrictEqual(
    previousSetting,
    statusLineSetting,
  );
  if (isSettingChanged) {
    writeSettings(settingsPath, { ...settings, statusLine: statusLineSetting });
  }
  return { isScriptChanged, isSettingChanged, previousSetting, settingsPath };
}

function readSettings(settingsPath) {
  if (!existsSync(settingsPath)) return {};
  const text = readFileSync(settingsPath, 'utf8');
  if (text.trim() === '') return {};
  const settings = parseSettings(settingsPath, text);
  if (!isPlainObject(settings)) {
    throw new Error(
      `${settingsPath} does not hold a JSON object, so it was left alone.`,
    );
  }
  return settings;
}

function parseSettings(settingsPath, text) {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(
      `${settingsPath} is not valid JSON, so it was left alone: ${error.message}`,
    );
  }
}

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function copyScript(scriptPath) {
  const source = readFileSync(STATUS_LINE_SOURCE);
  if (existsSync(scriptPath) && readFileSync(scriptPath).equals(source)) {
    return false;
  }
  mkdirSync(join(scriptPath, '..'), { recursive: true });
  copyFileSync(STATUS_LINE_SOURCE, scriptPath);
  chmodSync(scriptPath, EXECUTABLE_MODE);
  return true;
}

function buildStatusLineSetting(previousSetting) {
  const userOptions = isPlainObject(previousSetting) ? previousSetting : {};
  return {
    ...PTAH_STATUS_LINE,
    ...DEFAULT_STATUS_LINE_OPTIONS,
    ...userOptions,
    ...PTAH_STATUS_LINE,
  };
}

function writeSettings(settingsPath, settings) {
  mkdirSync(join(settingsPath, '..'), { recursive: true });
  const targetPath = existsSync(settingsPath)
    ? realpathSync(settingsPath)
    : settingsPath;
  const partialPath = `${targetPath}.ptah-partial`;
  const settingsMode = readFileMode(targetPath);
  rmSync(partialPath, { force: true });
  writeFileSync(
    partialPath,
    `${JSON.stringify(settings, null, JSON_INDENT)}\n`,
    {
      mode: settingsMode,
    },
  );
  chmodSync(partialPath, settingsMode);
  renameSync(partialPath, targetPath);
}

function readFileMode(filePath) {
  return existsSync(filePath)
    ? statSync(filePath).mode & FILE_PERMISSION_BITS
    : DEFAULT_SETTINGS_MODE;
}

function describeInstall({
  isScriptChanged,
  isSettingChanged,
  previousSetting,
  settingsPath,
}) {
  if (!isScriptChanged && !isSettingChanged) {
    return 'ptah status line is already installed: nothing changed.';
  }
  const lines = [];
  if (isScriptChanged) {
    lines.push(`Installed the status line script at ${STATUS_LINE_COMMAND}.`);
  }
  if (isSettingChanged) {
    lines.push(
      `Registered it in ${settingsPath}, keeping every other setting.`,
    );
  }
  if (isSettingChanged && isOtherStatusLine(previousSetting)) {
    lines.push(
      `It replaced the status line that ran ${previousSetting.command ?? JSON.stringify(previousSetting)}, which is left where it was.`,
    );
  }
  return lines.join('\n');
}

function isOtherStatusLine(previousSetting) {
  return (
    isPlainObject(previousSetting) &&
    previousSetting.command !== STATUS_LINE_COMMAND
  );
}

function warnWithoutJq() {
  const isJqInstalled = spawnSync('jq', ['--version']).status === 0;
  if (!isJqInstalled) {
    console.warn(
      'The status line reads its input with jq, which is not on the PATH: install jq.',
    );
  }
}

function main() {
  if (process.argv[2] !== 'install' || process.argv.length !== 3) {
    throw new Error(USAGE);
  }
  console.log(describeInstall(installStatusLine(join(homedir(), '.claude'))));
  warnWithoutJq();
}

function isRunAsScript() {
  return import.meta.url === pathToFileURL(process.argv[1] ?? '').href;
}

if (isRunAsScript()) {
  try {
    main();
  } catch (error) {
    console.error(`ptah statusline: ${error.message}`);
    process.exit(1);
  }
}
