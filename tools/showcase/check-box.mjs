// Refuses a box a demo may not record on, for ptah walkthrough --local --box.
// Usage: node tools/showcase/check-box.mjs <address>

import {
  describeProjectBoxRefusals,
  describeRefusal,
} from './dev-box-rule.mjs';

const USAGE = 'Usage: node tools/showcase/check-box.mjs <address>';
const EXIT_REFUSED = 1;
const EXIT_USAGE = 2;

const [address, ...extraWords] = process.argv.slice(2);
if (!address || extraWords.length > 0) {
  console.error(USAGE);
  process.exit(EXIT_USAGE);
}
const refusals = await describeProjectBoxRefusals(address).catch((error) => [
  error.message,
]);
if (refusals.length > 0) {
  console.error(describeRefusal(refusals));
  process.exit(EXIT_REFUSED);
}
