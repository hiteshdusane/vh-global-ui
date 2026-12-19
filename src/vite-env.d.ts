/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SITE_THEME?: 'frosted-glass' | 'material-expressive' | 'tonal-spot';
  readonly VITE_APP_SCRIPT_EXCEL_URL?: string;
  readonly VITE_GA_MEASUREMENT_ID?: string;
  readonly VITE_GA_DEBUG?: string;
}
