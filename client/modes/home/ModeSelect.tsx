import { useState } from 'react'
import type { LoadedPack } from '../../../cards/types.ts'
import { ENGINE_VERSION } from '../../../engine/version.ts'
import { t } from '../../i18n/index.ts'
import { TutorialPage } from '../tutorial/TutorialPage.tsx'

interface ModeSelectProps {
  readonly packs: readonly LoadedPack[]
  readonly allPacks: readonly LoadedPack[]
  readonly enabledPacks: readonly string[]
  readonly cards: number
  readonly issues: number
  readonly loading: boolean
  readonly onTogglePack: (id: string) => void
  readonly onFreeBattle: () => void
  readonly onLibrary: () => void
  readonly onReload: () => void
  readonly onShowIssues: () => void
}

export function ModeSelect({
  packs,
  allPacks,
  enabledPacks,
  cards,
  issues,
  loading,
  onTogglePack,
  onFreeBattle,
  onLibrary,
  onReload,
  onShowIssues,
}: ModeSelectProps) {
  const [aboutOpen, setAboutOpen] = useState(false)
  const [packsOpen, setPacksOpen] = useState(false)
  const [tutorialOpen, setTutorialOpen] = useState(false)
  const statusLine = loading ? t('home.statusLoading') : t('home.statusReady', { packs: packs.length, cards })

  return (
    <section className="home">
      <div className="home-glow" aria-hidden="true" />
      <div className="home-emblem" aria-hidden="true" />

      <div className="home-shell">
        <header className="home-brand">
          <h1 className="home-wordmark" aria-label={t('app.title')}>
            <img className="home-mark" src="./logo-mark.png" alt="" width={38} height={38} />
            <span>{t('app.title').slice(1)}</span>
          </h1>
          <p className="home-tagline">{t('home.tagline')}</p>
        </header>

        <main className="home-menu" aria-label={t('home.menuLabel')}>
          <p className="home-menu-label">{t('home.menuLabel')}</p>
          <div className="home-mode-list">
            <button type="button" className="home-menu-button home-menu-primary" onClick={onFreeBattle} disabled={loading}>
              <span className="home-menu-copy">
                <strong>{t('home.modeFree')}</strong>
                <small>{loading ? t('home.reloading') : t('home.lead')}</small>
              </span>
              <span className="home-menu-arrow" aria-hidden="true">→</span>
            </button>
            <button type="button" className="home-menu-button" disabled>
              <span className="home-menu-copy">
                <strong>{t('home.modeFull')}</strong>
              </span>
              <small>{t('home.preparing')}</small>
            </button>
          </div>

          <div className="home-utility-list">
            <button type="button" className="home-menu-button" onClick={onLibrary}>
              <span className="home-menu-copy">
                <strong>{t('home.library')}</strong>
              </span>
              <span className="home-menu-arrow" aria-hidden="true">→</span>
            </button>
            <button
              type="button"
              className={packsOpen ? 'home-menu-button home-menu-button-on' : 'home-menu-button'}
              aria-expanded={packsOpen}
              aria-controls="home-pack-panel"
              onClick={() => {
                setPacksOpen((open) => !open)
              }}
            >
              <span className="home-menu-copy">
                <strong>{t('home.packs')}</strong>
              </span>
              <small>{packsOpen ? t('home.collapse') : t('home.manage')}</small>
            </button>
            <button
              type="button"
              className="home-menu-button"
              onClick={() => {
                setTutorialOpen(true)
              }}
            >
              <span className="home-menu-copy">
                <strong>{t('tutorial.open')}</strong>
              </span>
              <span className="home-menu-arrow" aria-hidden="true">→</span>
            </button>
          </div>
        </main>

        {packsOpen && (
          <section id="home-pack-panel" className="home-packs" aria-label={t('home.packs')}>
            <div className="home-panel-head">
              <p>{t('home.packsHint')}</p>
              <button type="button" className="home-btn" onClick={onReload} disabled={loading}>
                {loading ? t('home.reloading') : t('home.reload')}
              </button>
            </div>
            {allPacks.length === 0 ? (
              <p className="hint">{t('home.packsEmpty')}</p>
            ) : (
              <ul className="home-pack-list">
                {allPacks.map((pack) => (
                  <li key={pack.packId}>
                    <label className="home-pack">
                      <input
                        type="checkbox"
                        checked={enabledPacks.includes(pack.packId)}
                        onChange={() => {
                          onTogglePack(pack.packId)
                        }}
                      />
                      <span className="home-pack-name">{pack.name}</span>
                      <code className="home-pack-id">{pack.packId}</code>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {aboutOpen && (
          <section id="home-about-panel" className="home-about">
            <p>{t('home.aboutBody', { engine: ENGINE_VERSION, packs: packs.length, cards, issues })}</p>
            <p>{t('home.aboutHint')}</p>
          </section>
        )}
      </div>

      <footer className="home-footer">
        <span className="home-status" role="status">
          <i className={loading ? 'home-dot' : 'home-dot home-dot-on'} aria-hidden="true" />
          {statusLine}
        </span>
        <div className="home-footer-actions">
          <button
            type="button"
            className={aboutOpen ? 'home-link home-link-on' : 'home-link'}
            aria-expanded={aboutOpen}
            aria-controls="home-about-panel"
            onClick={() => {
              setAboutOpen((open) => !open)
            }}
          >
            {t('home.about')}
          </button>
          {issues > 0 && (
            <button type="button" className="home-link home-issues" onClick={onShowIssues}>
              {t('app.issuesShow', { count: issues })}
            </button>
          )}
        </div>
        <span className="home-version">{t('home.engineVersion', { engine: ENGINE_VERSION })}</span>
      </footer>

      {tutorialOpen && (
        <TutorialPage
          onClose={() => {
            setTutorialOpen(false)
          }}
        />
      )}
    </section>
  )
}
