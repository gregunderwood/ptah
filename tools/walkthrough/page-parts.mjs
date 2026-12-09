const STARTING_CURSOR_POINT = { x: 640, y: 420 };

// Found by role, so native selects, ARIA comboboxes and dialogs work without page parts of the app's own.
export const ACCESSIBLE_PAGE_PARTS = {
  headerPixels: 0,
  startingCursorPoint: STARTING_CURSOR_POINT,
  findOpenDialog: (page) => page.getByRole('dialog').last(),
  findSelect: async (page, label) =>
    (await findOpenDialogOrPage(page))
      .getByRole('combobox', { name: label })
      .first(),
  findOption: (page, option) =>
    page.getByRole('option', { name: option }).first(),
};

// A select is looked for in the open dialog when there is one, since a modal dialog hides the page's own.
async function findOpenDialogOrPage(page) {
  const dialog = page.getByRole('dialog').last();
  return (await dialog.isVisible()) ? dialog : page;
}

export function choosePageParts(pageParts = {}) {
  return { ...ACCESSIBLE_PAGE_PARTS, ...pageParts };
}
