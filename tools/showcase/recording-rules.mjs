// What a terminal recording may reach: never a host in terminal.refusedHosts, a dev box from demos.devBoxes only under --local, and no credential it cannot mask.
// ptah terminal's check and ptah typed-session both apply it.

import { isSecretLookingName } from './api-examples.mjs';
import { listTypedSecrets, listTypedTexts } from './typed-steps.mjs';

// ptah terminal sets it to local or pull-request, so a session wrapped in another command still knows where its recording goes.
export const RECORDING_MODE_VARIABLE = 'PTAH_TERMINAL_RECORDING';
export const LOCAL_RECORDING = 'local';
export const PULL_REQUEST_RECORDING = 'pull-request';
export const ASSIGNMENT_INSIDE_WORD = /(?:^|[^\w-])([A-Za-z_][A-Za-z0-9_]*)=/g;
const NOTHING_LEAVES_THIS_MACHINE =
  'only under --local, which uploads and posts nothing';

export function isLocalRecording(environment) {
  return environment[RECORDING_MODE_VARIABLE] === LOCAL_RECORDING;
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
  { refusedHosts, devBoxes, isLocal, environment },
) {
  const knownHosts = [...refusedHosts, ...devBoxes];
  return [
    ...describeSessionHostRefusals(script.host, {
      refusedHosts,
      devBoxes,
      isLocal,
    }),
    ...describeTypedTextRefusals(script, knownHosts),
    ...describeTypedSecretRefusals(script, environment, knownHosts),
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

// Only a value whose variable looks like a credential is masked, so any other name would be recorded in clear.
function describeTypedSecretRefusals(script, environment, knownHosts) {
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
    const hosts = findHostsNamed([value], knownHosts);
    if (hosts.length > 0) {
      return [
        `type-secret reads ${variable}, whose value names the host ${hosts.join(', ')}.`,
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
