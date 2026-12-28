import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  build: {
    chunkSizeWarningLimit: 1400,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'city-atlas',
              test: /node_modules\/city-timezones/,
            },
            {
              name: 'ephemeris',
              test: /node_modules\/astronomy-engine/,
            },
            {
              name: 'vendor',
              test: /node_modules\/(react|react-dom|dexie|papaparse|lucide-react)/,
            },
          ],
        },
      },
    },
  },
});
