import { useCallback, useEffect, useState } from 'react'

/**
 * Lets the page offer "install the app" the way a native app would.
 *
 * Chrome, Edge and Android hand the page an install prompt that can be shown on
 * demand. iPhone and iPad have no such prompt, so there the person is shown how
 * to use Share > Add to Home Screen instead.
 */

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export type InstallMode = 'prompt' | 'ios' | null

const DISMISSED_KEY = 'aplymac-install-dismissed-at'
const SNOOZE_MS = 14 * 24 * 60 * 60 * 1000

function isInstalled() {
  if (typeof window === 'undefined') return false
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true
  return Boolean(standalone || iosStandalone)
}

function isIosDevice() {
  const ua = navigator.userAgent
  const iPadOnMac = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1
  return /iPhone|iPad|iPod/i.test(ua) || iPadOnMac
}

function wasRecentlyDismissed() {
  try {
    const at = Number(localStorage.getItem(DISMISSED_KEY))
    return Number.isFinite(at) && at > 0 && Date.now() - at < SNOOZE_MS
  } catch {
    return false
  }
}

function rememberDismissal() {
  try {
    localStorage.setItem(DISMISSED_KEY, String(Date.now()))
  } catch {
    // Private mode or blocked storage: the banner simply may return next visit.
  }
}

export function useInstallPrompt() {
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null)
  const [hidden, setHidden] = useState(() => isInstalled() || wasRecentlyDismissed())

  useEffect(() => {
    if (hidden) return

    const onBeforeInstall = (event: Event) => {
      event.preventDefault() // Keep the prompt so it can be shown from our own banner.
      setInstallEvent(event as InstallPromptEvent)
    }
    const onInstalled = () => {
      setInstallEvent(null)
      setHidden(true)
    }

    window.addEventListener('beforeinstallprompt', onBeforeInstall)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [hidden])

  const mode: InstallMode = hidden ? null : installEvent ? 'prompt' : isIosDevice() ? 'ios' : null

  const dismiss = useCallback(() => {
    rememberDismissal()
    setHidden(true)
  }, [])

  const install = useCallback(async () => {
    if (!installEvent) return
    try {
      await installEvent.prompt()
      const choice = await installEvent.userChoice
      if (choice.outcome === 'dismissed') rememberDismissal()
    } catch (error) {
      console.warn('The install prompt could not be shown.', error)
    } finally {
      setInstallEvent(null)
      setHidden(true)
    }
  }, [installEvent])

  return { mode, install, dismiss }
}
