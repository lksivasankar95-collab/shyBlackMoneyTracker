import { useCallback, useRef, useState } from 'react'
import { useToast } from '../components/Toast'
import { useTranslation } from '../i18n'
import { downloadBlob, shareFiles } from '../utils/downloadUtils'
import { DOWNLOAD_RELATIVE_PATH, isAndroidNative, openSavedFile } from '../utils/downloadService'

/**
 * One behaviour for every export in the app:
 *   download -> the file is saved to the phone's Downloads folder
 *   share    -> the phone's share menu opens with the file
 *
 * `build` returns { blob, filename } or an array of them.
 */
export function useFileExport() {
  const { t } = useTranslation()
  const { addToast } = useToast()
  const [busy, setBusy] = useState(null)
  const running = useRef(false)

  const run = useCallback(async (mode, build, title) => {
    if (running.current) return { ok: false }
    running.current = true
    setBusy(mode)
    try {
      const files = [await build()].flat().filter(Boolean)
      if (files.length === 0 || files.some((f) => !f.blob || f.blob.size === 0)) throw new Error('empty export')
      if (mode === 'share') {
        const res = await shareFiles(files, title)
        if (!res.shared && res.method !== 'cancelled') {
          addToast(t(res.method === 'unsupported' ? 'notifications.share_unsupported' : 'export.share_failed'), 'error')
        }
        return { ok: res.shared, cancelled: res.method === 'cancelled' }
      }
      const saved = []
      for (const f of files) {
        const res = await downloadBlob(f.blob, f.filename)
        if (!res.success) throw new Error(res.error || 'save failed')
        saved.push(res)
      }
      const last = saved[saved.length - 1]
      addToast(
        isAndroidNative() ? t('notifications.saved_to_path', { path: DOWNLOAD_RELATIVE_PATH }) : t('notifications.download_success'),
        'success', 6000, null,
        isAndroidNative() && saved.length === 1
          ? { label: t('export.open'), onClick: () => openSavedFile(last.uri, last.mimeType) }
          : undefined,
      )
      return { ok: true, saved }
    } catch (err) {
      console.error('[EXPORT]', err)
      addToast(t('notifications.download_error'), 'error')
      return { ok: false, error: err }
    } finally {
      running.current = false
      setBusy(null)
    }
  }, [addToast, t])

  return { busy, run }
}
