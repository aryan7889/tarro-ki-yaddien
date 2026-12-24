/** Reads a colour from tokens.css, so the 3D scene follows the same palette as the page. */
export const token = (name: `--${string}`) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
