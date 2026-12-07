import { defineConfig } from 'vite';

// base './' keeps asset paths relative so the build works on GitHub Pages subpaths.
export default defineConfig({ base: './' });
