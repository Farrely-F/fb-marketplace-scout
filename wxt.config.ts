import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  srcDir: '.',
  modules: ['@wxt-dev/module-react'],
  vite: () => ({ plugins: [tailwindcss()] }),
  manifest: {
    name: 'Marketplace Scout',
    description: 'Seen tracking, newest-first discovery, seller age and fuzzy search for Facebook Marketplace. Local only.',
    permissions: ['storage'],
    browser_specific_settings: { gecko: { id: 'marketplace-scout@local' } },
  },
});
