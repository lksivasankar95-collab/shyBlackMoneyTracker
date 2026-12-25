import { useTranslation } from '../i18n'

const NAMES = { en: 'English', ta: 'தமிழ்', hi: 'हिन्दी', te: 'తెలుగు', kn: 'ಕನ್ನಡ' }

export default function LanguagePicker() {
  const { lang, setLang } = useTranslation()
  return (
    <div className="flex flex-wrap justify-center gap-1.5">
      {Object.entries(NAMES).map(([code, name]) => (
        <button key={code} type="button" onClick={() => setLang(code)} aria-pressed={lang === code}
          className={`px-3 py-2.5 rounded-lg text-xs font-medium border transition-colors ${lang === code ? 'bg-neon/10 text-neon border-neon/30' : 'text-gray-500 border-white/[0.06] hover:text-white'}`}>
          {name}
        </button>
      ))}
    </div>
  )
}
