import { LOCAL_STORAGE_KEYS, type LocaleOption } from "@/constants";
import i18n from "@/i18n/i18n";
export { getClientLocale } from "./locale-preference";

export function setClientLocale(locale: LocaleOption) {
  window.localStorage.setItem(LOCAL_STORAGE_KEYS.locale, locale);
  void i18n.changeLanguage(locale);
}
