// @ts-check
import { defineConfig } from 'astro/config';

// Static build, deployable to Vercel (framework preset detects Astro, no adapter
// needed). `site` is only used for absolute URLs in OG tags / canonical links.
export default defineConfig({
  site: 'https://lukewang.space',
  trailingSlash: 'ignore',
  build: {
    format: 'directory',
  },
});
