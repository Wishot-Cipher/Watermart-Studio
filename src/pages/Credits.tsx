import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, Check, Sparkles, WandSparkles } from 'lucide-react'
import { CREDITS_LIVE } from '@/config/features'
import '@/styles/credits.css'

const PACKS = [
  { name: 'Starter', note: 'To try AI upscaling on a few photos' },
  { name: 'Plus', note: 'For regular weekly batches', featured: true },
  { name: 'Studio', note: 'For heavy days with 100+ photos' },
] as const

const PROMISES = [
  'Watermarking stays free and unlimited.',
  'Credits are only used for AI upscaling, which makes zoomed-in photos clearer.',
  'If an upscale fails, your credit is returned automatically.',
] as const

/** The credits screen. While CREDITS_LIVE is false it is a clearly marked preview. */
export default function CreditsPage() {
  const navigate = useNavigate()

  return (
    <div className="credits-page">
      <header className="credits-header">
        <button className="wizard-back-button" aria-label="Go back" onClick={() => navigate(-1)}>
          <ArrowLeft size={18} aria-hidden="true" />
        </button>
        <h1>Credits</h1>
        <span aria-hidden="true" />
      </header>

      {!CREDITS_LIVE && (
        <div className="credits-construction" role="status">
          <span className="credits-construction-icon" aria-hidden="true">🚧</span>
          <div>
            <strong>Under construction</strong>
            <p>Credits arrive with AI upscaling. Nothing here can charge you yet.</p>
          </div>
        </div>
      )}

      <section className="credits-balance" aria-labelledby="credits-balance-title">
        <span className="credits-balance-icon" aria-hidden="true"><Sparkles size={18} /></span>
        <h2 id="credits-balance-title">Your credits</h2>
        <p className="credits-balance-value">— <small>credits</small></p>
        <p className="credits-balance-note">New accounts get 5 free credits to try the AI upscaler.</p>
        <button className="wizard-primary-button" disabled>
          {CREDITS_LIVE ? 'Sign in' : 'Sign in · coming soon'}
        </button>
      </section>

      <section aria-labelledby="credits-how-title">
        <h2 id="credits-how-title" className="credits-section-title">How credits work</h2>
        <ul className="credits-promises">
          {PROMISES.map(promise => (
            <li key={promise}>
              <Check size={15} aria-hidden="true" />
              <span>{promise}</span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="credits-packs-title">
        <h2 id="credits-packs-title" className="credits-section-title">Credit packs</h2>
        <div className="credits-packs">
          {PACKS.map(pack => (
            <article key={pack.name} className={`credits-pack${'featured' in pack ? ' is-featured' : ''}`}>
              <WandSparkles size={16} aria-hidden="true" />
              <div className="credits-pack-copy">
                <strong>{pack.name}</strong>
                <span>{pack.note}</span>
              </div>
              <span className="credits-pack-price">Pricing soon</span>
            </article>
          ))}
        </div>
        <p className="credits-footnote">Payments will be handled securely by Paystack: cards, bank transfer and USSD.</p>
      </section>

      <Link className="wizard-text-button credits-home-link" to="/">Back to home</Link>
    </div>
  )
}
