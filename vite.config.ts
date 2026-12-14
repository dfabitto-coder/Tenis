import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'icon.svg'],
        manifest: {
          id: '/',
          name: 'Tenis - Pronósticos y En Vivo',
          short_name: 'Tenis',
          description: 'Análisis y predicciones de tenis en vivo con aprendizaje supervisado en tiempo real.',
          theme_color: '#0b0f17',
          background_color: '#0b0f17',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'vendor-react',
                test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
                priority: 30,
              },
              {
                name: 'vendor-ui',
                test: /node_modules[\\/](lucide-react|motion|framer-motion|canvas-confetti)[\\/]/,
                priority: 25,
              },
              {
                name: 'app-modals',
                test: /src[\\/]components[\\/](CloudSyncModal|PushNotificationModal|LearningHistoryModal|MatchDetailModal|H2HSimulatorModal|ShadowDashboard|RiskProfileManager|StatisticsSection|ApiConfigModal)\.tsx$/,
                priority: 15,
              },
              {
                name: 'app-services',
                test: /src[\\/](services|utils|data)[\\/]/,
                priority: 10,
              },
            ],
          },
        },
      },
    },
    server: {
      hmr: false,
      watch: null,
    },
  };
});
