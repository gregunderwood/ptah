const STARTING_CURSOR_POINT = { x: 640, y: 420 };

// Found by role, so any app with accessible dialogs and selects works without its own page parts.
export const ACCESSIBLE_PAGE_PARTS = {
  headerPixels: 0,
  startingCursorPoint: STARTING_CURSOR_POINT,
  findOpenDialog: (page) => page.getByRole('dialog').last(),
  findSelect: (page, label) =>
    page.getByRole('dialog').last().getByRole('combobox', { name: label }),
  findOption: (page, option) =>
    page.getByRole('option', { name: option }).first(),
};

export function choosePageParts(pageParts = {}) {
  return { ...ACCESSIBLE_PAGE_PARTS, ...pageParts };
}
