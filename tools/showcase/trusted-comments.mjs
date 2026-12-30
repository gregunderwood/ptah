import { isDesign, isDesignCheck } from './design-check.mjs';
import { isHandoff } from './handoff-comments.mjs';
import { isPlanComment } from './showcase-plan.mjs';
import {
  isNitsAddressed,
  isReviewRound,
  isRoundAnswer,
} from './review-rounds.mjs';

const OWNER_ASSOCIATION = 'OWNER';
const WRITING_PERMISSIONS = ['admin', 'write'];
const TOOL_MARKER = /^\s*<!-- (?:pr|showcase)-/;
// In the order a comment is named by, so a plan is not called captured evidence.
const READ_SHAPES = [
  { name: 'a review round', matches: isReviewRound },
  { name: '"Nits addressed"', matches: isNitsAddressed },
  { name: 'an answer to a review round', matches: isRoundAnswer },
  { name: 'a showcase plan', matches: isPlanComment },
  { name: 'a design', matches: isDesign },
  { name: 'a design check', matches: isDesignCheck },
  { name: 'a handoff', matches: isHandoff },
  {
    name: 'captured evidence or a presentation note',
    matches: (body) => TOOL_MARKER.test(body),
  },
];

// Anyone can comment on a public repository, so only what somebody who can write to it says is read.
// Comments in no shape the tools read are left out too, unless the owner wrote them, so a shape missing here is never trusted.
export function keepTrustedComments(comments, { readPermission, warn }) {
  const canWriteByLogin = new Map();
  return comments.filter((comment) => {
    if (comment.authorAssociation === OWNER_ASSOCIATION) return true;
    const shape = findReadShape(comment);
    if (!shape) return false;
    if (!canWriteByLogin.has(comment.author)) {
      canWriteByLogin.set(
        comment.author,
        canWrite(comment, shape, readPermission),
      );
    }
    if (canWriteByLogin.get(comment.author)) return true;
    warn(
      `ignored ${shape.name} by ${comment.author}, who cannot write to this repository: ${comment.url}`,
    );
    return false;
  });
}

function findReadShape(comment) {
  return READ_SHAPES.find(({ matches }) => matches(comment.body ?? ''));
}

// A member, collaborator or contributor may only be able to read, so the association alone settles nothing but the owner.
// Guessing either way could end a review that is still open, so a permission GitHub does not give stops the read.
function canWrite(comment, shape, readPermission) {
  try {
    return WRITING_PERMISSIONS.includes(readPermission(comment.author));
  } catch (error) {
    throw new Error(
      `cannot tell whether ${comment.author} can write to this repository, so ${shape.name} at ${comment.url} can be neither read nor ignored: ${error.message}`,
    );
  }
}
