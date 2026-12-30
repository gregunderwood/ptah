const RELEASE_TAG = /^v(\d+)\.(\d+)\.(\d+)$/;

export const PTAH_REPOSITORY = 'gregunderwood/ptah';

export function isReleaseTag(tag) {
  return RELEASE_TAG.test(tag ?? '');
}

export function tagOfVersion(version) {
  return `v${version}`;
}

export function isOlderTag(tag, otherTag) {
  if (!isReleaseTag(tag) || !isReleaseTag(otherTag)) return false;
  const numbers = readNumbers(tag);
  const otherNumbers = readNumbers(otherTag);
  const firstDifference = numbers.findIndex(
    (number, index) => number !== otherNumbers[index],
  );
  return (
    firstDifference !== -1 &&
    numbers[firstDifference] < otherNumbers[firstDifference]
  );
}

function readNumbers(tag) {
  return RELEASE_TAG.exec(tag).slice(1).map(Number);
}
