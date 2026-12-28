// Fills in {date} and {time}, and finds where {cursor} asks the caret to go.
export function render(text, now = new Date()) {
  const filled = text
    .replace(/\r\n?/g, '\n')
    .replaceAll('{date}', () => now.toLocaleDateString(undefined, { dateStyle: 'long' }))
    .replaceAll('{time}', () => now.toLocaleTimeString(undefined, { timeStyle: 'short' }));
  const at = filled.indexOf('{cursor}');
  if (at < 0) return { text: filled, after: '' };
  const after = filled.slice(at + 8).replaceAll('{cursor}', '');
  return { text: filled.slice(0, at) + after, after };
}
