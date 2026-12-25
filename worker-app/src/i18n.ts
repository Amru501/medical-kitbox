import i18n from "i18next";
import { initReactI18next } from "react-i18next";

void i18n.use(initReactI18next).init({
  lng: "en",
  fallbackLng: "en",
  resources: {
    en: {
      translation: {
        appName: "Smart Medical Kitbox",
        households: "Households",
        visits: "Visits",
        followUps: "Follow-ups",
        settings: "Settings",
        comingLater: "This page will be available in a later update.",
        navigation: "Main navigation",
        sessionLoading: "Checking your session…",
        loginTitle: "Sign in",
        loginEmail: "Email",
        loginPassword: "Password",
        loginSubmit: "Sign in",
        loginSubmitting: "Signing in…",
        loginError: {
          invalid: "Email or password is incorrect.",
          locked: "This account is temporarily locked. Try again later.",
          network: "Could not reach the server. Check the connection and try again.",
          not_worker: "This app is only for field workers.",
          unknown: "Sign-in failed. Try again.",
        },
        settingsFullName: "Name",
        settingsRole: "Role",
        logout: "Log out",
        role: {
          worker: "Field worker",
          doctor: "Doctor",
          hospital_admin: "Hospital admin",
          system_operator: "System operator",
        },
      },
    },
  },
  interpolation: { escapeValue: false },
});

export default i18n;

