import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'id.sch.smpn24bandung.sijap',
  appName: 'SIJAP SMPN 24',
  webDir: 'www',
  backgroundColor: '#FAF7F2',
  android: {
    allowMixedContent: false,
    backgroundColor: '#FAF7F2'
  },
  plugins: {
    LocalNotifications: {
      iconColor: '#0A1128'
    }
  }
};

export default config;
