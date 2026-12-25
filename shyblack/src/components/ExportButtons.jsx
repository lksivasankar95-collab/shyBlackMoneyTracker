import { Download, Loader2, Share2 } from 'lucide-react'
import { useTranslation } from '../i18n'
import { useFileExport } from '../hooks/useFileExport'

/** Download and Share, side by side, for anything the app can export. */
export default function ExportButtons({ build, title, disabled = false, onDone }) {
  const { t } = useTranslation()
  const { busy, run } = useFileExport()
  const go = async (mode) => {
    const res = await run(mode, build, title)
    if (res.ok) onDone?.(mode, res)
  }
  const icon = (mode, Icon) => (busy === mode ? <Loader2 size={16} className="animate-spin" /> : <Icon size={16} />)
  return (
    <div className="grid grid-cols-2 gap-2">
      <button type="button" onClick={() => go('download')} disabled={disabled || !!busy} className="btn-primary !px-3 text-sm flex items-center justify-center gap-2 disabled:opacity-40">
        {icon('download', Download)} {t('export.download')}
      </button>
      <button type="button" onClick={() => go('share')} disabled={disabled || !!busy} className="btn-secondary !px-3 text-sm flex items-center justify-center gap-2 disabled:opacity-40">
        {icon('share', Share2)} {t('export.share')}
      </button>
    </div>
  )
}
