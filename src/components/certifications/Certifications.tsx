import { certifications } from '@/data/certifications'
import { SectionHeading } from '@/components/ui/SectionHeading'
import { EmptyState } from '@/components/ui/EmptyState'
import { Reveal } from '@/components/ui/Reveal'
import { Icon } from '@/components/ui/Icon'
import { useUI } from '@/store/ui'
import { t } from '@/lib/i18n'

export function Certifications() {
  const { mode } = useUI()
  return (
    <section id="certifications" className="scene">
      <div className="container-site">
        <SectionHeading
          numeral="05"
          eyebrow={t(mode, 'certifications.eyebrow')}
          titleLines={[t(mode, 'certifications.titleLines1'), t(mode, 'certifications.titleLines2')]}
          description={t(mode, 'certifications.description')}
          amplifyMark
        />

        {certifications.length > 0 ? (
          <ol className="rule-list">
            {certifications.map((c, i) => {
              const pad = String(i + 1).padStart(2, '0')
              const description = c.descriptionKey ? t(mode, c.descriptionKey) : c.description
              const imageAlt = c.imageAltKey
                ? t(mode, c.imageAltKey)
                : (c.imageAlt ?? c.title)
              const completedDate = c.dateKey ? t(mode, c.dateKey) : c.year
              const linked = Boolean(c.credentialUrl)

              const image = c.image && (
                <picture>
                  {c.imageAvif && <source srcSet={c.imageAvif} type="image/avif" />}
                  <img
                    src={c.image}
                    alt={imageAlt}
                    loading="lazy"
                    decoding="async"
                    width={2400}
                    height={1853}
                    className="block h-auto w-full object-contain"
                  />
                </picture>
              )

              return (
                <li
                  key={c.title}
                  className={'panel' + (i > 0 ? ' border-t border-edge' : '')}
                >
                  <Reveal direction="left">
                    <div
                      className={
                        'group grid gap-10 py-10 md:items-start' +
                        (c.image
                          ? ' md:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-16'
                          : '')
                      }
                    >
                      {c.image && (
                        <div>
                          {linked ? (
                            <a
                              href={c.credentialUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`${t(mode, 'certifications.verifyLabel')}: ${c.title} (${t(
                                mode,
                                'certifications.opensNewTab',
                              )})`}
                              className="block rounded-xl border border-edge bg-surface p-2.5 shadow-[inset_0_1px_0_0_rgba(245,247,242,0.02)] transition-colors duration-500 hover:border-edge-strong sm:p-3.5"
                            >
                              {image}
                            </a>
                          ) : (
                            <div className="block rounded-xl border border-edge bg-surface p-2.5 shadow-[inset_0_1px_0_0_rgba(245,247,242,0.02)] sm:p-3.5">
                              {image}
                            </div>
                          )}
                          <div className="mt-4 flex items-center justify-between gap-4 px-1">
                            <span className="font-mono text-[10px] uppercase tracking-[0.22em] text-faint">
                              {t(mode, 'certifications.documentLabel')} · {pad}
                            </span>
                            <span className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.22em] text-faint">
                              {c.year}
                              {linked && (
                                <Icon name="arrow-up-right" size={12} className="text-accent" />
                              )}
                            </span>
                          </div>
                        </div>
                      )}

                      <div className={c.image ? 'md:pt-2' : undefined}>
                        <p className="flex items-center gap-3">
                          <span className="font-mono text-[11px] text-faint transition-colors duration-500 group-hover:text-accent">
                            {pad}
                          </span>
                          <span className="h-px w-8 bg-edge" aria-hidden />
                          <span className="eyebrow">{t(mode, 'certifications.documentLabel')}</span>
                        </p>

                        <h3 className="mt-5 font-display text-2xl font-semibold leading-tight tracking-[-0.02em] text-ink md:text-[28px]">
                          {c.title}
                        </h3>

                        <p className="mt-3 flex items-center gap-2 text-base text-muted">
                          <Icon name="badge-check" size={16} className="shrink-0 text-accent" />
                          {c.issuer}
                        </p>

                        <p className="mt-4 font-mono text-[11px] uppercase tracking-[0.18em] text-faint">
                          {t(mode, 'certifications.completedLabel')} · {completedDate}
                        </p>

                        <p className="mt-5 max-w-md text-[15px] leading-relaxed text-muted">
                          {description}
                        </p>

                        {linked && (
                          <a
                            href={c.credentialUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn-ghost mt-8"
                          >
                            {t(mode, 'certifications.verifyLabel')}
                            <span className="sr-only">
                              ({t(mode, 'certifications.opensNewTab')})
                            </span>
                            <Icon name="arrow-up-right" size={16} className="text-accent" />
                          </a>
                        )}
                      </div>
                    </div>
                  </Reveal>
                </li>
              )
            })}
          </ol>
        ) : (
          <EmptyState
            icon={<Icon name="graduation-cap" size={20} />}
            title={t(mode, 'certifications.emptyTitle')}
            description={t(mode, 'certifications.emptyDesc')}
          />
        )}
      </div>
    </section>
  )
}
