export const DEFAULT_COLOR_THEME = 'lusso';
export const COLOR_THEMES = Object.freeze(['lusso', 'green', 'twitter']);

export function normalizeColorTheme(value) {
  return COLOR_THEMES.includes(value) ? value : DEFAULT_COLOR_THEME;
}
