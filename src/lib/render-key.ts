// A new value on every server render. Used as the `key` of a list so that Next.js
// keeps no old rows when the page is rendered again (after saving, filtering, ...).
export function renderKey(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
