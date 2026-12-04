import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.ionic.starter',
  appName: 'liftlyIonic',
  webDir: 'www',
  plugins: {
    LocalNotifications: {
      // Cor do ícone da notificação no Android.
      iconColor: '#00B4D8'
    }
  }
};

export default config;
