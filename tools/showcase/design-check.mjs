import {
  RATINGS,
  describeUnreadFindings,
  parseFindings,
} from './review-rounds.mjs';
import { hasSizeRating, isRatedLarge } from './showcase-plan.mjs';

const DESIGN_HEADING = /^\s*## Design[ \t]*(?:\r?\n|$)/;
const DESIGN_CHECK_HEADING = /^\s*## Design check[ \t]*(?:\r?\n|$)/;
const WINDOWS_LINE_ENDING = /\r\n/g;
const COUNT_LINE = /^Count: (\d+) blocking, \d+ important, \d+ nits?\.?\s*$/m;

export function isDesign(commentBody) {
  return DESIGN_HEADING.test(commentBody);
}

export function isDesignCheck(commentBody) {
  return DESIGN_CHECK_HEADING.test(commentBody);
}

// The comments come oldest first, so a design posted after the last check has not been checked.
export function describeBuildReadiness(plan, issueComments) {
  if (!isRatedLarge(plan)) return describeReady(describeUnchecked(plan));
  const comments = issueComments.map((comment) => ({
    ...comment,
    body: (comment.body ?? '').replace(WINDOWS_LINE_ENDING, '\n'),
  }));
  const designIndex = comments.findLastIndex(({ body }) => isDesign(body));
  if (designIndex === -1) {
    return describeNotReady(
      'it is rated large, and no "## Design" comment gives its design',
    );
  }
  const designCheck = comments
    .slice(designIndex + 1)
    .findLast(({ body }) => isDesignCheck(body));
  if (designCheck === undefined) {
    return describeNotReady(
      'no "## Design check" comment answers its latest design',
    );
  }
  if (comments[designIndex].updatedAt > designCheck.createdAt) {
    return describeNotReady(
      'its design was edited after its check, so post it again as a new "## Design" and have that checked',
    );
  }
  return judgeDesignCheck(designCheck.body);
}

function describeUnchecked(plan) {
  return hasSizeRating(plan)
    ? `an issue rated ${plan.size.rating} needs no design check`
    : 'its plan was written before ratings';
}

function judgeDesignCheck(designCheck) {
  const blockingCount = parseFindings(designCheck).filter(
    (finding) => finding.rating === RATINGS.blocking,
  ).length;
  const unreadReason =
    describeUnreadCount(designCheck, blockingCount) ??
    describeUnreadFindings(designCheck);
  if (unreadReason) {
    return describeNotReady(`cannot read its design check: ${unreadReason}`);
  }
  if (blockingCount > 0) {
    return describeNotReady(
      `its design check leaves ${blockingCount} blocking, so post a new "## Design" that answers it and have that checked`,
    );
  }
  return describeReady('its design check leaves nothing blocking');
}

// A review round stays open on blocking and important alike, so its own count check only adds the two up.
function describeUnreadCount(designCheck, blockingCount) {
  const countLine = COUNT_LINE.exec(designCheck);
  if (!countLine) return 'it has no "Count:" line';
  const countedBlocking = Number(countLine[1]);
  if (countedBlocking === blockingCount) return null;
  return `its count says ${countedBlocking} blocking, but ${blockingCount} could be read`;
}

function describeReady(reason) {
  return { isReady: true, reason };
}

function describeNotReady(reason) {
  return { isReady: false, reason };
}
