// Prints the id of the PR's first trusted comment that opens with the marker, or nothing.
// Usage, from the capture tools: find-marked-comment.mjs <pr> <marker>

import { gitHubIssueComments } from './plan-comment.mjs';

const [pullRequest, marker] = process.argv.slice(2);

try {
  const comments = await gitHubIssueComments.list(pullRequest);
  const markedComment = comments.find((comment) =>
    (comment.body ?? '').startsWith(marker),
  );
  if (markedComment) console.log(markedComment.id);
} catch (error) {
  console.error(`find-marked-comment: ${error.message}`);
  process.exit(1);
}
