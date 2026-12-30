// What a terminal recording may reach: never a host in terminal.refusedHosts or one given by number, a dev box from demos.devBoxes only under --local, and no credential it cannot mask.
// ptah terminal's check and ptah typed-session both apply it.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isLoopbackName } from '../config/project-config.mjs';
import { isSecretLookingName } from './api-examples.mjs';
import {
  findHostsGivenByNumber,
  isHostGivenByNumber,
  isLoopbackAddress,
} from './numbered-hosts.mjs';
import { listTypedSecrets, listTypedTexts } from './typed-steps.mjs';

// ptah terminal sets it to local or pull-request, so a session wrapped in another command still knows where its recording goes.
export const RECORDING_MODE_VARIABLE = 'PTAH_TERMINAL_RECORDING';
export const LOCAL_RECORDING = 'local';
export const PULL_REQUEST_RECORDING = 'pull-request';
// ptah terminal writes the variables it will mask, each with its value's digest, to a private file and passes only its path, so the recorded command's environment holds nothing derived from a secret.
export const MASKED_VARIABLES_FILE_VARIABLE =
  'PTAH_TERMINAL_MASKED_VARIABLES_FILE';
export const RECORDER_VARIABLES = [
  RECORDING_MODE_VARIABLE,
  MASKED_VARIABLES_FILE_VARIABLE,
];
export const ASSIGNMENT_INSIDE_WORD = /(?:^|[^\w-])([A-Za-z_][A-Za-z0-9_]*)=/g;
const NOTHING_LEAVES_THIS_MACHINE =
  'only under --local, which uploads and posts nothing';
const LOCAL_SESSION_NEEDS_NO_HOST =
  'A session on this machine needs no host line: leave it out for a local shell.';
const COULD_BE_ANY_BOX = 'a box given by number could be any box';
const IF_IT_IS_NO_HOST =
  'If it is no host, such as a version, put the command in a script and run that.';

export function isLocalRecording(environment) {
  return environment[RECORDING_MODE_VARIABLE] === LOCAL_RECORDING;
}

export function describeMaskedVariableDigests(secretVariables) {
  return secretVariables
    .map((variable) => `${variable.name}:${digestValue(variable.value)}\n`)
    .join('');
}

export function parseMaskedVariableDigests(text) {
  const entries = text
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => line.split(':'));
  return new Map(entries);
}

// Null outside ptah terminal, where nothing would mask what is typed.
export function readMaskedVariablesGiven(environment, readFile = readUtf8) {
  const file = environment[MASKED_VARIABLES_FILE_VARIABLE];
  if (!file) return null;
  try {
    return parseMaskedVariableDigests(readFile(file));
  } catch (error) {
    throw new Error(
      `refusing to run: cannot read ${file}, the list of variables ptah terminal masks (${error.code ?? error.message}).`,
    );
  }
}

// Masked in the recording as well, so a command that reads the digest file never shows what it holds.
export function listWithDigests(secretVariables) {
  return secretVariables.flatMap((variable) => [
    variable,
    { name: variable.name, value: digestValue(variable.value) },
  ]);
}

function digestValue(value) {
  return createHash('sha256').update(value).digest('hex');
}

function readUtf8(file) {
  return readFileSync(file, 'utf8');
}

export function findHostsNamed(texts, hosts) {
  const joinedText = texts.join(' ');
  return hosts.filter((host) =>
    new RegExp(`\\b${host}\\b`, 'i').test(joinedText),
  );
}

// A dev box is named only in a recording that stays on this machine; a refused host never is.
export function describeHostRefusals(
  texts,
  { refusedHosts, devBoxes, isLocal },
) {
  const refusals = [];
  const namedRefusedHosts = findHostsNamed(texts, refusedHosts);
  if (namedRefusedHosts.length > 0) {
    refusals.push(
      `the command names the real host ${namedRefusedHosts.join(', ')}. Record against the local stack or a virtual environment instead.`,
    );
  }
  const numberedHosts = findHostsGivenByNumber(texts);
  if (numberedHosts.length > 0) {
    refusals.push(
      `the command gives ${numberedHosts.join(', ')}, and ${COULD_BE_ANY_BOX}. Give a dev box by name, or this machine as localhost. ${IF_IT_IS_NO_HOST}`,
    );
  }
  const namedDevBoxes = isLocal ? [] : findHostsNamed(texts, devBoxes);
  if (namedDevBoxes.length > 0) {
    refusals.push(
      `the command names the dev box ${namedDevBoxes.join(', ')}, which a recording reaches ${NOTHING_LEAVES_THIS_MACHINE}.`,
    );
  }
  return refusals;
}

export function describeTypedScriptRefusals(
  script,
  { refusedHosts, devBoxes, isLocal, environment, maskedVariables },
) {
  const knownHosts = [...refusedHosts, ...devBoxes];
  return [
    ...describeSessionHostRefusals(script.host, {
      refusedHosts,
      devBoxes,
      isLocal,
    }),
    ...describeTypedTextRefusals(script, knownHosts),
    ...describeTypedSecretRefusals(script, {
      environment,
      knownHosts,
      maskedVariables,
    }),
  ];
}

function describeSessionHostRefusals(
  host,
  { refusedHosts, devBoxes, isLocal },
) {
  if (host === null) return [];
  if (isListed(host, refusedHosts)) {
    return [
      `the typed session opens on ${host}, which terminal.refusedHosts refuses for every recording.`,
    ];
  }
  if (isLoopbackName(host)) {
    return [
      `the typed session opens on ${host}, a loopback name, which a terminal recording never counts as a dev box. ${LOCAL_SESSION_NEEDS_NO_HOST}`,
    ];
  }
  if (isLoopbackAddress(host)) {
    return [
      `the typed session opens on ${host}, a loopback address. ${LOCAL_SESSION_NEEDS_NO_HOST}`,
    ];
  }
  if (isHostGivenByNumber(host)) {
    return [
      `the typed session opens on ${host}, and ${COULD_BE_ANY_BOX}. Give a dev box by name${describeList(devBoxes)}.`,
    ];
  }
  if (!isListed(host, devBoxes)) {
    return [
      `the typed session opens on ${host}, which is not a dev box the adapter lists in demos.devBoxes${describeList(devBoxes)}.`,
    ];
  }
  if (!isLocal) {
    return [
      `the typed session opens on ${host}, a dev box, so it records ${NOTHING_LEAVES_THIS_MACHINE}.`,
    ];
  }
  return [];
}

function describeTypedTextRefusals(script, knownHosts) {
  const typedTexts = listTypedTexts(script);
  const refusals = [];
  const otherHosts = findHostsNamed(typedTexts, knownHosts).filter(
    (host) => !isSameHost(host, script.host),
  );
  if (otherHosts.length > 0) {
    refusals.push(
      `the typed session types the host ${otherHosts.join(', ')}. A session stays on its own host.`,
    );
  }
  const numberedHosts = findHostsGivenByNumber(typedTexts);
  if (numberedHosts.length > 0) {
    refusals.push(
      `the typed session types ${numberedHosts.join(', ')}, and ${COULD_BE_ANY_BOX}. A session stays on its own host. ${IF_IT_IS_NO_HOST}`,
    );
  }
  const typedCredentials = [
    ...new Set(typedTexts.flatMap(findCredentialsSetIn)),
  ];
  if (typedCredentials.length > 0) {
    refusals.push(
      `the typed session types a value for ${typedCredentials.join(', ')}, where it cannot be masked. Type it with type-secret from an environment variable instead.`,
    );
  }
  return refusals;
}

// Only a value ptah terminal was started with is masked, so one set by a wrapper, or under a name that does not look like a credential, would be recorded in clear.
function describeTypedSecretRefusals(
  script,
  { environment, knownHosts, maskedVariables },
) {
  return listTypedSecrets(script).flatMap((variable) => {
    const value = environment[variable];
    if (!isSecretLookingName(variable)) {
      return [
        `type-secret reads ${variable}, which does not look like a credential, so its value would not be masked. Name it like one, such as ${variable}_PASSWORD.`,
      ];
    }
    if (!value) {
      return [`type-secret reads ${variable}, which is not set.`];
    }
    if (maskedVariables === null) {
      return [
        `type-secret reads ${variable}, but type-secret runs only under ptah terminal, which masks what it types; nothing would mask it here.`,
      ];
    }
    if (maskedVariables.get(variable) !== digestValue(value)) {
      return [
        `type-secret reads ${variable}, whose value ptah terminal was not started with, so the recording would not mask it. Set it in ptah terminal's environment, or as env ${variable}=… before the command, not inside a wrapper.`,
      ];
    }
    const hosts = findHostsNamed([value], knownHosts);
    if (hosts.length > 0) {
      return [
        `type-secret reads ${variable}, whose value names the host ${hosts.join(', ')}.`,
      ];
    }
    if (findHostsGivenByNumber([value]).length > 0) {
      return [
        `type-secret reads ${variable}, whose value gives a host by number, and ${COULD_BE_ANY_BOX}.`,
      ];
    }
    return [];
  });
}

function findCredentialsSetIn(text) {
  return [...text.matchAll(ASSIGNMENT_INSIDE_WORD)]
    .map((match) => match[1])
    .filter(isSecretLookingName);
}

function isListed(host, hosts) {
  return hosts.some((listedHost) => isSameHost(listedHost, host));
}

function isSameHost(host, otherHost) {
  return host.toLowerCase() === otherHost?.toLowerCase();
}

function describeList(hosts) {
  return hosts.length > 0 ? `: ${hosts.join(', ')}` : ', which lists none';
}
