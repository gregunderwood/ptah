export const NOTES = [
  { title: 'Water the tomatoes', isDone: true },
  { title: 'Order more twine', isDone: false },
];

export function addNote(title) {
  const trimmedTitle = title.trim();
  if (trimmedTitle) NOTES.push({ title: trimmedTitle, isDone: false });
}
