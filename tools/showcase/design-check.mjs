import {
  RATINGS,
  describeUnreadFindings,
  parseFindings,
} from './review-rounds.mjs';
import { hasSizeRating, isRatedLarge } from './showcase-plan.mjs';

const DESIGN_HEADING = /^\s*## Design[ \t]*(?:\r?\n|$)/;
const DESIGN_CHECK_HEADING = /^\s*## Design check[ \t]*(?:\r?\n|$)/;
const WINDOWS_LINE_ENDING = /\r\n/g;
// Indented, in a list or in bold too, so no count of something blocking is passed over.
const COUNT_LINES = /^[ \t>*_+\d.-]*Count[ \t:*_]*(\d+)[ \t*_]*blocking\b/gim;

export function isDesign(commentBody) {
  return DESIGN_HEADING.test(commentBody);
}

export function isDesignCheck(commentBody) {
  return DESIGN_CHECK_HEADING.test(commentBody);
}

// The comments come oldest first, so a design posted after the last check has not been checked.
export function describeBuildReadiness(plan, issueComments) {
  if (!isRatedLarge(plan)) return describeReady(describeUnchecked(plan));
  const bodies = issueComments.map((comment) =>
    (comment.body ?? '').replace(WINDOWS_LINE_ENDING, '\n'),
  );
  const designIndex = bodies.findLastIndex(isDesign);
  if (designIndex === -1) {
    return describeNotReady(
      'it is rated large, and no "## Design" comment gives its design',
    );
  }
  const designCheck = bodies.slice(designIndex + 1).findLast(isDesignCheck);
  if (designCheck === undefined) {
    return describeNotReady(
      'no "## Design check" comment answers its latest design',
    );
  }
  return judgeDesignCheck(designCheck);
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
  const blockingCounts = [...designCheck.matchAll(COUNT_LINES)].map(
    ([, blocking]) => Number(blocking),
  );
  if (blockingCounts.length === 0) return 'it has no "Count:" line';
  const wrongCount = blockingCounts.find((count) => count !== blockingCount);
  if (wrongCount === undefined) return null;
  return `its count says ${wrongCount} blocking, but ${blockingCount} could be read`;
}

function describeReady(reason) {
  return { isReady: true, reason };
}

function describeNotReady(reason) {
  return { isReady: false, reason };
}
