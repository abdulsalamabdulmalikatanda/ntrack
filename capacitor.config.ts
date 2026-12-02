import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.ntrack.app',
  appName: 'NTrack',
  webDir: 'dist',
  backgroundColor: '#F5F6F8',
  android: {
    backgroundColor: '#F5F6F8',
  },
  ios: {
    contentInset: 'automatic',
  },
}

export default config
