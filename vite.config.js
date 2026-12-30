import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import path from 'path'

// The normal client build, plus a small server bundle (see package.json "build")
// that prerenders Sellio's public marketing/legal routes.
// @capacitor-firebase/messaging's web version imports Firebase's web SDK. Sellio's website
// uses that SDK itself for browser alerts (src/lib/webPush.js), but the plugin is for the
// Android app only, so its web version gets the stub instead and stays inert.
const pluginWebStub = {
  name: 'sellio-firebase-plugin-web-stub',
  enforce: 'pre',
  resolveId(source, importer) {
    if (source === 'firebase/messaging' && importer && /[\\/]@capacitor-firebase[\\/]messaging[\\/]/.test(importer)) {
      return path.resolve(__dirname, './src/lib/firebaseMessagingWebStub.js');
    }
    return null;
  },
};

export default defineConfig(() => ({
  logLevel: 'error',
  plugins: [
    pluginWebStub,
    react(),
  ],
  build: {
    rollupOptions: {
      output: {
        // The map's worker (maplibre-gl, in components/home/MapHome.jsx) is a .mjs file, shipped as its makers wrote
        // it. Named .js, every host sends it as a script: the website's, and the ones inside Sellio's apps.
        assetFileNames: (file) => `assets/[name]-[hash]${(file.names?.[0] || file.name || '').endsWith('.mjs') ? '.js' : '[extname]'}`,
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
