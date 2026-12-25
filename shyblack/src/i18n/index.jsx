import { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react'
import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'

import en from './en.json'
import ta from './ta.json'
import hi from './hi.json'
import te from './te.json'
import kn from './kn.json'
import messages from './messages.json'
import tips from './tips.json'

const LANG_KEY = 'finora_language'
const DEFAULT_LANG = 'en'
const FALLBACK_LANG = 'en'
const SUPPORTED_LANGS = ['en', 'ta', 'hi', 'te', 'kn']

const resources = {
  en: { translation: en },
  ta: { translation: ta },
  hi: { translation: hi },
  te: { translation: te },
  kn: { translation: kn },
}

function getSavedLanguage() {
  try {
    const saved = localStorage.getItem(LANG_KEY)
    if (saved && SUPPORTED_LANGS.includes(saved)) return saved
  } catch { /* silent */ }
  return DEFAULT_LANG
}

function saveLanguage(lang) {
  try {
    localStorage.setItem(LANG_KEY, lang)
  } catch { /* silent */ }
}

i18n.use(initReactI18next).init({
  resources,
  lng: getSavedLanguage(),
  fallbackLng: FALLBACK_LANG,
  interpolation: { escapeValue: false },
  returnNull: false,
  returnEmptyString: false,
})

/** For code outside React hooks: reads the current language at call time. */
// eslint-disable-next-line react-refresh/only-export-components
export const tr = (key, params) => i18n.t(key, params)

const slug = (text) => String(text).toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60)

// Messages the app builds itself ("Spending up 12% vs last month"). They stay in
// English in the data and are translated only when shown, so switching language
// also changes older messages, and PDF files (English letters only) are not hit.
const ORDER = { ta: 0, hi: 1, te: 2, kn: 3 }
const PATTERNS = Object.entries(messages)
  .filter(([en]) => en.includes('{}'))
  .map(([en, out]) => ({
    // An amount can carry any currency sign, so "₹{}" matches "₹500" and "$500".
    re: new RegExp(`^${en.split(/(₹\{\}|\{\})/).map((s) => (
      s === '{}' ? '([\\s\\S]*?)' : s === '₹{}' ? '((?:S\\$)?[^A-Za-z]+?)' : s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    )).join('')}$`),
    fixed: en.replace(/\{\}/g, '').length,
    out: out.map((text) => text.replace(/₹(\{\d\})/g, '$1')),
  }))
  .sort((a, b) => b.fixed - a.fixed)
const cache = new Map()

/** Locale for dates on screen. Digits stay 0-9 in all of these. */
// eslint-disable-next-line react-refresh/only-export-components
export const dateLocale = () => `${i18n.language || 'en'}-IN`

const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DATE_TEXT = /^(\d{1,2} )?(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)([a-z]*)( \d{1,2},?)?( \d{2,4})?$/

const EN_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

function localDateText(text) {
  const weekday = EN_DAYS.indexOf(text)
  // 4 January 2026 is a Sunday.
  if (weekday >= 0) return new Date(2026, 0, 4 + weekday).toLocaleDateString(dateLocale(), { weekday: 'short' })
  const m = text.match(DATE_TEXT)
  if (!m) return null
  const day = new Date(2026, EN_MONTHS.indexOf(m[2]), 15)
  const month = day.toLocaleDateString(dateLocale(), { month: m[3] ? 'long' : 'short' })
  return text.replace(m[2] + m[3], month)
}

function exactText(text, at) {
  if (Object.hasOwn(messages, text)) return messages[text][at]
  const date = localDateText(text)
  if (date) return date
  return i18n.t(`ui.${slug(text)}`, { defaultValue: text })
}

/** Translates an English label or message the app made; other text is shown as is. */
// eslint-disable-next-line react-refresh/only-export-components
export function trLabel(text) {
  if (typeof text !== 'string' || !slug(text)) return text
  if (/^[\w.]+$/.test(text) && text.includes('.') && i18n.exists(text)) return i18n.t(text)
  const lang = i18n.language
  const at = ORDER[lang]
  if (at === undefined) return i18n.t(`ui.${slug(text)}`, { defaultValue: text })
  const exact = exactText(text, at)
  if (exact !== text) return exact
  const key = `${lang}|${text}`
  if (cache.has(key)) return cache.get(key)
  let out = text
  for (const p of PATTERNS) {
    const m = text.match(p.re)
    if (!m || m.slice(1).some((v) => v.includes(' · '))) continue
    out = p.out[at].replace(/\{(\d)\}/g, (_, i) => (slug(m[+i + 1]) ? exactText(m[+i + 1], at) : m[+i + 1]))
    break
  }
  if (out === text && text.includes(' · ')) out = text.split(' · ').map(trLabel).join(' · ')
  if (cache.size > 500) cache.clear()
  cache.set(key, out)
  return out
}

/** Short tip list for a language, or null when the English list should be used. */
// eslint-disable-next-line react-refresh/only-export-components
export const localTips = () => tips[i18n.language] || null

const LanguageContext = createContext({
  lang: DEFAULT_LANG,
  setLang: () => {},
  t: (key) => key || '',
  translations: {},
  isLoaded: true,
  supportedLanguages: SUPPORTED_LANGS,
})

export function I18nProvider({ children }) {
  const [lang, setLangState] = useState(getSavedLanguage)
  const [isLoaded] = useState(true)

  useEffect(() => {
    i18n.changeLanguage(lang)
  }, [lang])

  const setLang = useCallback((newLang) => {
    if (!SUPPORTED_LANGS.includes(newLang)) return
    setLangState(newLang)
    saveLanguage(newLang)
    i18n.changeLanguage(newLang)
  }, [])

  // A new function per language, so lists memoised with [t] are rebuilt.
  const t = useMemo(() => {
    const translate = i18n.getFixedT(lang)
    return (key, params) => (key ? translate(key, params) : '')
  }, [lang])

  return (
    <LanguageContext.Provider value={{ lang, setLang, t, translations: {}, isLoaded, supportedLanguages: SUPPORTED_LANGS }}>
      {children}
    </LanguageContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useTranslation() {
  const ctx = useContext(LanguageContext)
  return { t: ctx.t, lang: ctx.lang, setLang: ctx.setLang, isLoaded: ctx.isLoaded, supportedLanguages: ctx.supportedLanguages }
}

// eslint-disable-next-line react-refresh/only-export-components
export function useCurrentLanguage() {
  const ctx = useContext(LanguageContext)
  return { lang: ctx.lang, setLang: ctx.setLang, supportedLanguages: ctx.supportedLanguages }
}

export { LanguageContext, SUPPORTED_LANGS, DEFAULT_LANG }
