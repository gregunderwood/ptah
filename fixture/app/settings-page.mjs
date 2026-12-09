// One native select on the page, and a dialog holding a native select and an ARIA combobox.
export function renderSettingsPage() {
  return `<h1>Settings</h1>
<label for="sort">Sort notes by</label>
<select id="sort"><option>Newest</option><option>Title</option></select>
<p id="sort-chosen">Sorted by Newest</p>
<button id="open-print">Print settings</button>
<dialog id="print" aria-labelledby="print-title">
  <h2 id="print-title">Print settings</h2>
  <label for="size">Paper size</label>
  <select id="size"><option>Small</option><option>Large</option></select>
  <span id="margins-label">Margins</span>
  <button id="margins" role="combobox" aria-labelledby="margins-label" aria-expanded="false" aria-controls="margin-options">Normal</button>
  <ul id="margin-options" role="listbox" hidden>
    <li role="option">Normal</li>
    <li role="option">Wide</li>
  </ul>
  <p id="print-chosen">Small paper, Normal margins</p>
  <button id="close-print">Done</button>
</dialog>
<script>
  const byId = (id) => document.getElementById(id);
  const describePrint = () => \`\${byId('size').value} paper, \${byId('margins').textContent} margins\`;
  byId('sort').addEventListener('change', () => {
    byId('sort-chosen').textContent = \`Sorted by \${byId('sort').value}\`;
  });
  byId('open-print').addEventListener('click', () => byId('print').showModal());
  byId('close-print').addEventListener('click', () => byId('print').close());
  byId('size').addEventListener('change', () => {
    byId('print-chosen').textContent = describePrint();
  });
  byId('margins').addEventListener('click', () => {
    const isOpen = byId('margins').getAttribute('aria-expanded') === 'true';
    byId('margins').setAttribute('aria-expanded', String(!isOpen));
    byId('margin-options').hidden = isOpen;
  });
  for (const option of byId('margin-options').children) {
    option.addEventListener('click', () => {
      byId('margins').textContent = option.textContent;
      byId('margins').setAttribute('aria-expanded', 'false');
      byId('margin-options').hidden = true;
      byId('print-chosen').textContent = describePrint();
    });
  }
</script>`;
}
