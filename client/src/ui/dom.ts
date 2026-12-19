/**
 * Tiny DOM helper. All UI is built with createElement + textContent, never innerHTML:
 * textContent treats text as text, so a name like `<img onerror=...>` is shown literally
 * instead of being parsed as HTML (that's how XSS is prevented by construction).
 * ESLint enforces this with a ban on innerHTML/outerHTML/insertAdjacentHTML.
 */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}
