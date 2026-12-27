import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.inventra.app',
  appName: 'Inventra',
  webDir: 'dist',
  server: {
    /* La app se sirve desde http://localhost en el WebView para poder hablar por HTTP
       con el servidor Inventra de la red local (ej. http://192.168.1.50:3001). */
    androidScheme: 'http',
    cleartext: true,
  },
  android: {
    allowMixedContent: true,
    backgroundColor: '#f4f6f4',
  },
};

export default config;
