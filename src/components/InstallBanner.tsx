import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Download, Share, X } from 'lucide-react'
import { useInstallPrompt } from '@/hooks/useInstallPrompt'
import '@/styles/installBanner.css'

const SHOW_AFTER_MS = 3500

/** A slim, dismissible "install the app" note at the top of the home screen. */
export default function InstallBanner() {
  const { pathname } = useLocation()
  const { mode, install, dismiss } = useInstallPrompt()
  const [ready, setReady] = useState(false)

  // Not the first thing people see: let the page settle, then offer.
  useEffect(() => {
    const timer = window.setTimeout(() => setReady(true), SHOW_AFTER_MS)
    return () => window.clearTimeout(timer)
  }, [])

  // Only on the home screen, never in the middle of editing or exporting.
  if (!mode || !ready || pathname !== '/') return null

  return (
    <aside className="install-banner" role="complementary" aria-label="Install Aplymac">
      <img className="install-banner-icon" src="/icons/icon-192x192.png" alt="" width="40" height="40" />
      <div className="install-banner-copy">
        <strong>Install Aplymac</strong>
        {mode === 'ios' ? (
          <span>
            Tap <Share size={13} aria-label="Share" className="install-banner-share" /> then “Add to Home Screen”.
          </span>
        ) : (
          <span>Opens faster and works like an app.</span>
        )}
      </div>
      {mode === 'prompt' && (
        <button className="install-banner-action" onClick={() => void install()}>
          <Download size={14} aria-hidden="true" />
          Install
        </button>
      )}
      <button className="install-banner-close" onClick={dismiss} aria-label="Not now">
        <X size={16} aria-hidden="true" />
      </button>
    </aside>
  )
}
