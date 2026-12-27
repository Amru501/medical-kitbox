import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "org.smartmedicalkitbox.worker",
  appName: "Smart Medical Kitbox",
  webDir: "dist",
  // Development only: the WebView is HTTPS while the local API is HTTP.
  // Chrome on the phone can open that HTTP URL; the app cannot unless
  // cleartext is allowed and fetch runs through native HTTP (no CORS).
  server: {
    cleartext: true,
  },
  plugins: {
    CapacitorHttp: {
      enabled: true,
    },
    CapacitorSQLite: {
      androidIsEncryption: true,
    },
  },
};

export default config;

