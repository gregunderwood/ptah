import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { FORM_FACTORS } from '../lib/full-page-screenshot.mjs';

const PNG_SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');
const IMAGE_EXTENSION = /\.(?:png|jpe?g|webp|gif)$/i;

export function listImageNames(item) {
  const sides = item.isAfterOnly ? ['after'] : ['before', 'after'];
  return item.pages.flatMap((page) =>
    sides.flatMap((side) =>
      Object.keys(FORM_FACTORS).map(
        (formFactorName) =>
          `${describePageInName(page)}-${formFactorName}-${side}.png`,
      ),
    ),
  );
}

// As ptah screenshots names its own shots: a moved page, <before>=<after>, by where it is now.
function describePageInName(page) {
  return page
    .slice(page.indexOf('=') + 1)
    .replace(/^\//, '')
    .replaceAll('/', '-');
}

export function findImageProblems(item, folder) {
  if (!existsSync(folder)) return ['the folder does not exist'];
  const imageNames = listImageNames(item);
  const strayImages = readdirSync(folder).filter(
    (fileName) =>
      IMAGE_EXTENSION.test(fileName) && !imageNames.includes(fileName),
  );
  return [
    ...imageNames.flatMap((imageName) => findImageProblem(imageName, folder)),
    ...strayImages.map(
      (fileName) => `${fileName} is not one of the item's images`,
    ),
  ];
}

function findImageProblem(imageName, folder) {
  const path = join(folder, imageName);
  if (!existsSync(path)) return [`${imageName} is missing`];
  return isPng(readFileSync(path)) ? [] : [`${imageName} is not a PNG`];
}

function isPng(contents) {
  return contents.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE);
}
