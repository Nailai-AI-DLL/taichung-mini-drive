import { defineConfig } from 'vite';

// GitHub Pages 部署時網址在 /taichung-mini-drive/ 底下,由 workflow 設 VITE_BASE(decisions/0022)
export default defineConfig({
  base: process.env.VITE_BASE ?? '/',
  // 維持靜態匯入與 modulepreload；地圖、物理引擎、繪圖函式庫各用內容雜湊快取。
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'physics', test: /node_modules[\\/]@dimforge[\\/]/ },
            { name: 'three', test: /node_modules[\\/]three[\\/]/ },
            { name: 'public-space', test: /[\\/]open-space\.json$/ },
            { name: 'land-cover', test: /[\\/]land-cover\.json$/ },
          ],
        },
      },
    },
  },
  server: { port: 5173, strictPort: true },
});
