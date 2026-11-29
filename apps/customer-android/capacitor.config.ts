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
      launchShowDuration: 2000,
      launchAutoHide: true,
      backgroundColor: '#fef9c3',
      showSpinner: true,
      spinnerColor: '#0f172a',
    },
  },
};

export default config;
