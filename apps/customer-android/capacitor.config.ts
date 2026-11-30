import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'uz.yagonataxi.customer',
  appName: 'Yagona Taxi',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1800,
      launchAutoHide: true,
      backgroundColor: '#0B0B0B',
      showSpinner: true,
      spinnerColor: '#FFC107',
    },
  },
};

export default config;
