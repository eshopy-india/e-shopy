import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'biz.eshopy.app',
  appName: 'E-Shopy',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    hostname: 'eshopy.biz',
  },
  android: {
    allowMixedContent: true,
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: true,
      launchShowDuration: 400,
      backgroundColor: '#FFFFFF',
      showSpinner: false,
    },
    SystemBars: {
      style: 'LIGHT',
      insetsHandling: 'disable',
    },
    Geolocation: {
      permissions: ['location', 'coarseLocation'],
    },
  },
};

export default config;
