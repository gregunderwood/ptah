export const HANDOFF_MARKER = '<!-- handoff -->';

export function isHandoff(body) {
  return body.startsWith(HANDOFF_MARKER);
}

export function findLatestHandoff(comments) {
  return comments.findLast(({ body }) => isHandoff(body ?? ''));
}
