import { LOCALES, LOCAL_STORAGE_KEYS, type LocaleOption } from "@/constants";

export function getClientLocale(): LocaleOption {
  const savedLocale = typeof window === "undefined" ? null : window.localStorage.getItem(LOCAL_STORAGE_KEYS.locale);
  if (savedLocale && LOCALES.includes(savedLocale as LocaleOption)) return savedLocale as LocaleOption;

  const preferredLocales = typeof navigator === "undefined" ? [] : [...navigator.languages, navigator.language];
  return preferredLocales.some((locale) => locale.toLowerCase().startsWith("tr")) ? "tr" : "en";
}