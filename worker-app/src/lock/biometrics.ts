import { AndroidBiometryStrength, BiometricAuth } from "@aparajita/capacitor-biometric-auth";
import { Capacitor } from "@capacitor/core";

export interface BiometricAdapter {
  isAvailable(): Promise<boolean>;
  authenticate(reason: string): Promise<boolean>;
}

export const nativeBiometrics: BiometricAdapter = {
  async isAvailable() {
    if (!Capacitor.isNativePlatform()) return false;
    try {
      const info = await BiometricAuth.checkBiometry();
      return info.isAvailable;
    } catch {
      return false;
    }
  },
  async authenticate(reason: string) {
    if (!Capacitor.isNativePlatform()) return false;
    try {
      await BiometricAuth.authenticate({
        reason,
        androidBiometryStrength: AndroidBiometryStrength.strong,
        allowDeviceCredential: false,
      });
      return true;
    } catch {
      return false;
    }
  },
};
