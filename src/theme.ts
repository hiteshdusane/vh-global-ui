export const themeNames = ['frosted-glass', 'material-expressive', 'tonal-spot'] as const;
export type SiteTheme = typeof themeNames[number];

export function resolveTheme(value?: string): SiteTheme {
  const normalized = value?.trim().toLowerCase();
  return themeNames.find((name) => name === normalized) ?? 'frosted-glass';
}

export const siteTheme = resolveTheme(import.meta.env.VITE_SITE_THEME);

// Curated Material semantic roles preserve the exact palettes selected for the
// site, including neutral surfaces, rather than rotating or tinting their hues.
const materialPalettes = {
  'material-expressive': {
    primary: '#315e62', 'on-primary': '#ffffff',
    'primary-container': '#d8e7e4', 'on-primary-container': '#223436',
    secondary: '#486563', 'secondary-container': '#dfece7',
    'on-secondary-container': '#293d37',
    tertiary: '#49656f', 'tertiary-container': '#deeaee',
    'on-tertiary-container': '#283b43',
    surface: '#f5f8f7', 'surface-container-low': '#eff5f3',
    'surface-container': '#e6efec', 'surface-container-high': '#d8e7e4',
    'on-surface': '#223436', 'on-surface-variant': '#4c5f60',
    outline: '#728585', 'outline-variant': '#c5d5d1',
    'inverse-surface': '#223436', 'inverse-on-surface': '#f5f8f7',
    'inverse-primary': '#b2d7d4',
  },
  'tonal-spot': {
    primary: '#4e535b', 'on-primary': '#ffffff',
    'primary-container': '#e2e3e5', 'on-primary-container': '#25282d',
    secondary: '#5a5d62', 'secondary-container': '#e9e9ea',
    'on-secondary-container': '#292c31',
    tertiary: '#5f6268', 'tertiary-container': '#e7e8ea',
    'on-tertiary-container': '#292c31',
    surface: '#f8f8f7', 'surface-container-low': '#f2f2f1',
    'surface-container': '#ececeb', 'surface-container-high': '#e2e3e5',
    'on-surface': '#25282d', 'on-surface-variant': '#55585e',
    outline: '#787b80', 'outline-variant': '#d1d2d4',
    'inverse-surface': '#25282d', 'inverse-on-surface': '#f8f8f7',
    'inverse-primary': '#d3d5d8',
  },
} as const;

// Run before React renders. The root scope also reaches body-portaled dialogs.
export function initializeTheme() {
  document.documentElement.dataset.theme = siteTheme;
  if (siteTheme === 'frosted-glass') return;

  const roles = {
    ...materialPalettes[siteTheme],
    error: '#ba1a1a', 'error-container': '#ffdad6', 'on-error-container': '#410002',
  };
  for (const [role, color] of Object.entries(roles)) {
    document.documentElement.style.setProperty(`--md-sys-color-${role}`, color);
  }
}
