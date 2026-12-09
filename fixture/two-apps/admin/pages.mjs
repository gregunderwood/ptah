const PEOPLE = [
  { name: 'Ada', role: 'Owner' },
  { name: 'Grace', role: 'Editor' },
  { name: 'Linus', role: 'Reader' },
];
const AUDIT_ENTRIES = [
  'Ada invited Grace',
  'Grace edited the welcome note',
  'Ada made Linus a reader',
];

function renderPeople() {
  const rows = PEOPLE.map(
    (person) => `<tr><td>${person.name}</td><td>${person.role}</td></tr>`,
  ).join('');
  return `<h1>People</h1><table><caption>Everyone with access</caption><thead><tr><th>Name</th><th>Role</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function renderAudit() {
  const entries = AUDIT_ENTRIES.map((entry) => `<li>${entry}</li>`).join('');
  return `<h1>Audit log</h1><ol>${entries}</ol>`;
}

export const PAGES = {
  '/': () =>
    '<h1>Fixture admin</h1><nav><a href="/people">People</a> <a href="/audit">Audit log</a></nav>',
  '/people': renderPeople,
  '/audit': renderAudit,
};
