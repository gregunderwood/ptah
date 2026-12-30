// Which box a demo may record on: one the adapter lists in demos.devBoxes, named, never one terminal.refusedHosts calls production.
// ptah walkthrough --box checks it before anything records, and a project's demo config can import it to check again.

import { isGivenByNumber } from '../config/given-by-number.mjs';
import {
  LOCAL_DOMAIN_SUFFIX,
  loadProjectConfig,
  loadProjectConfigSync,
} from '../config/project-config.mjs';

const WEB_SCHEMES = ['http:', 'https:'];
const REFUSAL_PREFIX = 'refusing to record:';

export function readBoxName(address) {
  const hostname = new URL(address).hostname.toLowerCase();
  return hostname.endsWith(LOCAL_DOMAIN_SUFFIX)
    ? hostname.slice(0, -LOCAL_DOMAIN_SUFFIX.length)
    : hostname;
}

export function describeBoxAddressRefusal(
  address,
  { devBoxes, productionBoxes },
) {
  const exampleAddress = describeExampleAddress(devBoxes);
  const url = parseAddress(address);
  if (!url) {
    return `the box address is not an address. Give a dev box by name, such as ${exampleAddress}.`;
  }
  if (url.username || url.password) {
    return 'the box address carries a username or password. Give the box by name alone.';
  }
  if (!WEB_SCHEMES.includes(url.protocol)) {
    return `the box address is not a web address. Give one such as ${exampleAddress}.`;
  }
  if (isGivenByNumber(url.hostname)) {
    return `${url.host} gives the box by number, which could be any box. Give a dev box by name: ${listBoxes(devBoxes)}.`;
  }
  const productionBox = findProductionBoxNamedIn(url.hostname, productionBoxes);
  if (productionBox) {
    return `${url.host} names ${productionBox}, a production box. A demo records only on a dev box: ${listBoxes(devBoxes)}.`;
  }
  if (!isListedDevBox(address, devBoxes)) {
    return `${url.host} is not a dev box the adapter lists in demos.devBoxes: ${listBoxes(devBoxes)}.`;
  }
  return null;
}

export async function describeProjectBoxRefusal(address, projectRoot) {
  return describeBoxRefusal(address, await loadProjectConfig(projectRoot));
}

function describeBoxRefusal(address, config) {
  if (!config.demos) {
    return 'ptah.config has no demos section, so it lists no dev boxes.';
  }
  return describeBoxAddressRefusal(address, {
    devBoxes: config.demos.devBoxes,
    productionBoxes: config.terminal.refusedHosts,
  });
}

// For a project's demo config: throws before Playwright opens a browser on a box the adapter does not allow.
export async function requireDevBox(address, projectRoot) {
  return allowOrThrow(
    address,
    await describeProjectBoxRefusal(address, projectRoot),
  );
}

// The same check for a config Playwright loads as CommonJS, which cannot await.
export function requireDevBoxSync(address, projectRoot) {
  return allowOrThrow(
    address,
    describeBoxRefusal(address, loadProjectConfigSync(projectRoot)),
  );
}

function allowOrThrow(address, refusal) {
  if (refusal) throw new Error(prefixRefusal(refusal));
  return address;
}

export function prefixRefusal(refusal) {
  return `${REFUSAL_PREFIX} ${refusal}`;
}

function parseAddress(address) {
  try {
    return new URL(address);
  } catch {
    return null;
  }
}

// Any label counts, so a production box cannot slip through under another domain.
function findProductionBoxNamedIn(hostname, productionBoxes) {
  const labels = hostname.toLowerCase().split('.');
  return productionBoxes.find((box) => labels.includes(box.toLowerCase()));
}

function isListedDevBox(address, devBoxes) {
  const boxName = readBoxName(address);
  return devBoxes.some((box) => box.toLowerCase() === boxName);
}

function describeExampleAddress(devBoxes) {
  return `http://${devBoxes[0] ?? 'dev-box'}`;
}

function listBoxes(devBoxes) {
  return devBoxes.join(', ');
}
