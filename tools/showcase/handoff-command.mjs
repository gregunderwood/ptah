// ptah handoff [<owner>/<repo>#]<number>
// Prints the issue's or PR's latest handoff comment by somebody who can write to the repository.

import { findLatestHandoff } from './handoff-comments.mjs';
import { gitHubIssueComments } from './plan-comment.mjs';

const USAGE = 'Usage: ptah handoff [<owner>/<repo>#]<issue or PR number>';
const HANDOFF_ADDRESS =
  /^(?:(?<repository>[\w.-]+\/[\w.-]+)#)?(?<number>[1-9]\d*)$/;

async function main() {
  const { repository, number } = parseAddress(process.argv.slice(2));
  if (repository) readFromRepository(repository);
  const handoff = findLatestHandoff(await gitHubIssueComments.list(number));
  if (!handoff) {
    throw new Error(
      `#${number} has no handoff comment by somebody who can write to the repository`,
    );
  }
  console.log(handoff.body);
}

function parseAddress([address, ...extraArguments]) {
  const match = HANDOFF_ADDRESS.exec(address ?? '');
  if (!match || extraArguments.length > 0) throw new Error(USAGE);
  return match.groups;
}

// gh fills {owner}/{repo} from GH_REPO, so a session started outside the checkout can still read its handoff.
function readFromRepository(repository) {
  process.env.GH_REPO = repository;
  process.env.PTAH_PROJECT_ROOT ??= process.cwd();
}

main().catch((error) => {
  console.error(`handoff: ${error.message}`);
  process.exit(1);
});
