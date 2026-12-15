import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { AnimatePresence, motion, useMotionValue, useSpring } from 'framer-motion'
import { Github } from 'lucide-react'
import { profile } from '@/data/profile'
import { SectionHeading } from '@/components/ui/SectionHeading'
import { Icon } from '@/components/ui/Icon'
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useUI } from '@/store/ui'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

/* ------------------------------------------------------------------ */
/*  CONTACT — an architectural shelf wall.                            */
/*                                                                    */
/*  Every real channel in `profile` becomes an illuminated niche in   */
/*  a dark wall. Clicking a niche dollies the camera toward it        */
/*  (perspective scale + translate), the rest of the wall darkens     */
/*  and blurs, and a detail plate staggers in beside it. Escape,      */
/*  "Back to shelves", or clicking/tapping anywhere outside the   */
/*  composition reverses the dolly. Prev/next wrap.                   */
/*                                                                    */
/*  Expanded layout is IN FLOW (grid beside the wall on desktop,      */
/*  stacked below it on mobile) with a viewport-bounded height and    */
/*  internal scroll — nothing is absolutely positioned against a     */
/*  short stage, so the plate can never clip top or bottom.          */
/*  Niche centres are measured from the wall's *untransformed*       */
/*  layout (offsetLeft/Top), never getBoundingClientRect under a      */
/*  live camera transform — the measure → transform → re-measure     */
/*  feedback loop that corrupted the old camera maths is gone.       */
/*  Empty channels never render — no invented destinations.          */
/* ------------------------------------------------------------------ */

type ChannelKind = 'email' | 'github' | 'linkedin' | 'resume' | 'terminal' | 'portfolio'

interface Channel {
  kind: ChannelKind
  num: string
  label: string
  value: string
  detail: string
  heading: string
  cta: string
  href?: string
  external?: boolean
  icon: 'mail' | 'linkedin' | 'file-down' | 'terminal' | 'globe' | 'github-mark'
  glyph: string
}

function buildChannels(mode: 'en' | 'ja', openTerminal: () => void): Channel[] {
  const list: Channel[] = []
  let n = 0
  const next = () => String(++n).padStart(2, '0')

  if (profile.email) {
    list.push({
      kind: 'email',
      num: next(),
      label: 'EMAIL',
      value: profile.email,
      detail: t(mode, 'contact.shelfEmailDetail'),
      heading: t(mode, 'contact.shelfEmailHeading'),
      cta: t(mode, 'contact.shelfCompose'),
      href: `mailto:${profile.email}?subject=${encodeURIComponent('Portfolio enquiry')}`,
      icon: 'mail',
      glyph: '@',
    })
  }
  if (profile.socials.github) {
    list.push({
      kind: 'github',
      num: next(),
      label: 'GITHUB',
      value: `@${profile.githubUsername}`,
      detail: t(mode, 'contact.shelfGithubDetail'),
      heading: t(mode, 'contact.shelfGithubHeading'),
      cta: t(mode, 'contact.shelfViewProfile'),
      href: profile.socials.github,
      external: true,
      icon: 'github-mark',
      glyph: 'GH',
    })
  }
  if (profile.socials.linkedin) {
    list.push({
      kind: 'linkedin',
      num: next(),
      label: 'LINKEDIN',
      value: 'Profile',
      detail: t(mode, 'contact.shelfLinkedinDetail'),
      heading: t(mode, 'contact.shelfLinkedinHeading'),
      cta: t(mode, 'contact.shelfOpenProfile'),
      href: profile.socials.linkedin,
      external: true,
      icon: 'linkedin',
      glyph: 'IN',
    })
  }
  if (profile.socials.resume) {
    list.push({
      kind: 'resume',
      num: next(),
      label: 'RESUME',
      value: t(mode, 'contact.shelfResumeValue'),
      detail: t(mode, 'contact.shelfResumeDetail'),
      heading: t(mode, 'contact.shelfResumeHeading'),
      cta: t(mode, 'contact.shelfViewResume'),
      href: profile.socials.resume,
      icon: 'file-down',
      glyph: 'CV',
    })
  }
  list.push({
    kind: 'terminal',
    num: next(),
    label: 'TERMINAL',
    value: t(mode, 'contact.shelfTerminalValue'),
    detail: t(mode, 'contact.shelfTerminalDetail'),
    heading: t(mode, 'contact.shelfTerminalHeading'),
    cta: t(mode, 'contact.shelfOpenTerminal'),
    icon: 'terminal',
    glyph: '>',
  })
  // Portfolio is this page itself — no redundant self-link shelf.
  void openTerminal
  return list
}

const CAMERA_EASE = [0.16, 1, 0.3, 1] as const

/**
 * Shelf primary action — warm amber, never the ivory `.btn-primary`.
 * Dark charcoal text on the amber fill keeps AA contrast on every
 * channel; hover lifts toward accent-2, focus ring stays site-wide.
 */
const SHELF_CTA_CLASS =
  'inline-flex h-11 items-center justify-center gap-2 rounded-full bg-accent px-6 text-sm font-semibold text-[#1e2a34] transition hover:bg-accent2 hover:shadow-[0_12px_28px_-12px_rgba(255,166,73,0.55)] active:translate-y-px'

/** Outlined pill — secondary actions (form submit inside the plate). */
const SHELF_GHOST_CLASS =
  'inline-flex h-10 items-center justify-center gap-2 rounded-full border border-edge-strong px-5 text-sm font-medium text-ink transition hover:border-accent hover:text-accent2 active:translate-y-px'

export function Contact() {
  const { openTerminal, mode } = useUI()
  const reduced = usePrefersReducedMotion()
  const isMobile = useMediaQuery('(max-width: 767px)')

  const sectionRef = useRef<HTMLElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLElement>(null)
  const nicheRefs = useRef<Array<HTMLButtonElement | null>>([])

  const [selected, setSelected] = useState<number | null>(null)
  const [hovered, setHovered] = useState<number | null>(null)
  const [form, setForm] = useState({ name: '', email: '', message: '' })
  const [enteredAt, setEnteredAt] = useState(0)

  const channels = useMemo(() => buildChannels(mode, openTerminal), [mode, openTerminal])
  const total = channels.length
  const active = selected !== null ? channels[selected] : null

  /* ---------------- Layout measurement (transform-free) ----------------
     Centres from offsetLeft/Top relative to the stage — unaffected by the
     camera transform on the wall. Re-measured on stage resize only.     */
  const [centres, setCentres] = useState<Record<number, { x: number; y: number }>>({})
  const [stageSize, setStageSize] = useState({ w: 0, h: 0 })

  const measure = useCallback(() => {
    const stage = stageRef.current
    if (!stage) return
    setStageSize({ w: stage.clientWidth, h: stage.clientHeight })
    const next: Record<number, { x: number; y: number }> = {}
    nicheRefs.current.forEach((el, i) => {
      if (!el) return
      next[i] = {
        x: el.offsetLeft + el.offsetWidth / 2,
        y: el.offsetTop + el.offsetHeight / 2,
      }
    })
    setCentres(next)
  }, [])

  useEffect(() => {
    measure()
    const ro = new ResizeObserver(() => measure())
    if (stageRef.current) ro.observe(stageRef.current)
    const onResize = () => measure()
    window.addEventListener('resize', onResize)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', onResize)
    }
  }, [measure, total])

  /* ---------------- Camera ---------------- */
  const camX = useMotionValue(0)
  const camY = useMotionValue(0)
  const camScale = useMotionValue(1)
  const camXSpring = useSpring(camX, { stiffness: 60, damping: 20, mass: 1 })
  const camYSpring = useSpring(camY, { stiffness: 60, damping: 20, mass: 1 })
  const camScaleSpring = useSpring(camScale, { stiffness: 55, damping: 19, mass: 1 })

  // Gentle dolly: the expanded grid already gives the panel room, so the
  // zoom only needs to make the selected niche the focal object.
  const ZOOM = isMobile ? 1.3 : 1.45

  useEffect(() => {
    if (selected === null || reduced) {
      camX.set(0)
      camY.set(0)
      camScale.set(1)
      return
    }
    const c = centres[selected]
    if (!c || stageSize.w === 0) return
    const fx = isMobile ? stageSize.w / 2 : stageSize.w * 0.38
    const fy = isMobile ? stageSize.h * 0.4 : stageSize.h / 2
    const cx = stageSize.w / 2
    const cy = stageSize.h / 2
    camX.set(fx - cx - (c.x - cx) * ZOOM)
    camY.set(fy - cy - (c.y - cy) * ZOOM)
    camScale.set(ZOOM)
  }, [selected, centres, stageSize, reduced, isMobile, camX, camY, camScale, ZOOM])

  const enterShelf = useCallback((i: number) => {
    setSelected(i)
    setEnteredAt(performance.now())
  }, [])

  const exitShelf = useCallback(() => {
    setSelected((cur) => {
      if (cur !== null) {
        requestAnimationFrame(() => {
          nicheRefs.current[cur]?.focus({ preventScroll: true })
        })
      }
      return null
    })
  }, [])

  const step = useCallback(
    (dir: 1 | -1) => {
      setSelected((cur) => {
        if (cur === null) return cur
        return (cur + dir + total) % total
      })
      setEnteredAt(performance.now())
    },
    [total],
  )

  /* Keyboard: Escape exits, arrows move within detail mode. */
  useEffect(() => {
    if (selected === null) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        exitShelf()
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault()
        step(1)
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault()
        step(-1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selected, exitShelf, step])

  /* Click-outside dismissal (window-level pointerdown, only while
     expanded). A press inside the detail panel or on any niche never
     dismisses — CTAs, the email form, prev/next and Back all live there
     and handle themselves; a press on any niche selects it through its
     own click. Anywhere else — empty stage, heading, availability line,
     page background — closes the detail view. Guarded for ~450ms after
     entering/stepping so the camera dolly itself can't instantly
     dismiss. The handler only closes; it never calls preventDefault or
     stopPropagation, so no action is ever swallowed. Touch works
     identically — pointerdown, no hover needed. Listener removed on
     close/unmount. */
  useEffect(() => {
    if (selected === null) return
    const onPointerDown = (e: PointerEvent) => {
      if (performance.now() - enteredAt < 450) return
      const target = e.target as Node | null
      if (!target) return
      if (panelRef.current?.contains(target)) return
      if (nicheRefs.current.some((el) => el?.contains(target))) return
      exitShelf()
    }
    window.addEventListener('pointerdown', onPointerDown)
    return () => window.removeEventListener('pointerdown', onPointerDown)
  }, [selected, enteredAt, exitShelf])

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    const subject = encodeURIComponent(`Portfolio contact - ${form.name || 'new message'}`)
    const body = encodeURIComponent(`${form.message}\n\n${form.name} (${form.email})`)
    window.location.href = `mailto:${profile.email}?subject=${subject}&body=${body}`
  }

  const dimmed = selected !== null
  const focusIdx = hovered ?? selected

  const headerRow = (
    <div className="mb-6 flex items-center justify-between gap-3">
      <p className="eyebrow">{t(mode, 'contact.shelfWallLabel')}</p>
      <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-faint">
        {String(total).padStart(2, '0')} {t(mode, 'contact.shelfNiches')}
      </p>
    </div>
  )

  return (
    /* overflow-x-clip (not hidden): hidden breaks sticky ancestors and
       clips the expanded composition; clip only guards horizontal bleed. */
    <section id="contact" ref={sectionRef} className="scene overflow-x-clip">
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 70% 55% at 50% 108%, rgba(255,166,73,0.06), transparent)',
        }}
        aria-hidden
      />
      <div className="container-site relative">
        <SectionHeading
          numeral="08"
          eyebrow={t(mode, 'contact.title')}
          titleLines={[t(mode, 'contact.title1'), t(mode, 'contact.title2')]}
          description={t(mode, 'contact.subtitle')}
          amplifyMark
        />

        {headerRow}

        {/* Expanded composition: wall + plate as in-flow grid columns.
            The plate column carries the height constraint; the wall cell
            is overflow-visible so the camera dolly isn't clipped. */}
        <div
          className={cn(
            'relative grid gap-6 md:gap-10',
            dimmed ? 'md:grid-cols-[minmax(0,1.55fr)_minmax(320px,400px)]' : 'md:grid-cols-1',
            'items-stretch',
          )}
        >
          {/* ---------- Stage / wall ---------- */}
          <div ref={stageRef} className="relative z-10 min-w-0" style={{ perspective: 1200 }}>
            <div
              className="pointer-events-none absolute -inset-x-4 -inset-y-6 rounded-[4px] border border-edge bg-[#1b2631] shadow-[inset_0_1px_0_rgba(255,243,227,0.05)]"
              aria-hidden
            >
              <span className="absolute inset-0 bg-grid-faint opacity-[0.35]" aria-hidden />
            </div>

            <motion.div
              style={{ x: camXSpring, y: camYSpring, scale: camScaleSpring }}
              className={cn(
                'relative origin-center',
                isMobile ? 'grid grid-cols-2 gap-3 p-2' : 'grid grid-cols-5 gap-4 p-2 md:gap-5',
              )}
            >
              {channels.map((ch, i) => {
                const isSel = selected === i
                const isFocused = focusIdx === i
                return (
                  <motion.button
                    key={ch.kind}
                    ref={(el) => {
                      nicheRefs.current[i] = el
                    }}
                    type="button"
                    onClick={() => enterShelf(i)}
                    onMouseEnter={() => setHovered(i)}
                    onMouseLeave={() => setHovered(null)}
                    onFocus={() => setHovered(i)}
                    onBlur={() => setHovered(null)}
                    aria-pressed={isSel}
                    aria-label={`${ch.label} — ${ch.value}. ${t(mode, 'contact.shelfOpenHint')}`}
                    aria-current={isSel ? 'true' : undefined}
                    animate={
                      reduced
                        ? { opacity: dimmed && !isSel ? 0.5 : 1, filter: 'blur(0px) brightness(1)' }
                        : {
                            opacity: dimmed && !isSel ? 0.35 : 1,
                            filter:
                              dimmed && !isSel
                                ? 'blur(2.5px) brightness(0.55)'
                                : 'blur(0px) brightness(1)',
                          }
                    }
                    transition={{ duration: reduced ? 0.15 : 0.9, ease: CAMERA_EASE }}
                    className={cn(
                      'group relative block overflow-hidden rounded-[3px] border text-left outline-none transition-shadow duration-700',
                      isSel
                        ? 'border-accent shadow-[0_0_0_1px_rgba(255,166,73,0.5),0_18px_45px_-18px_rgba(255,166,73,0.35)]'
                        : 'border-edge',
                      isMobile ? 'min-h-[118px]' : 'min-h-[210px]',
                    )}
                    style={{
                      background: isFocused
                        ? 'linear-gradient(160deg, #33465a 0%, #24323f 55%, #1c2833 100%)'
                        : 'linear-gradient(160deg, #2b3b4c 0%, #202e3b 55%, #1a242e 100%)',
                    }}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        'pointer-events-none absolute inset-x-6 top-0 h-16 transition-opacity duration-700',
                        isFocused ? 'opacity-100' : 'opacity-25',
                      )}
                      style={{
                        background:
                          'radial-gradient(ellipse 80% 100% at 50% 0%, rgba(255,166,73,0.35), transparent 70%)',
                      }}
                    />
                    <span
                      className="pointer-events-none absolute inset-2 rounded-[2px] border border-black/30 shadow-[inset_0_14px_24px_-12px_rgba(0,0,0,0.7)]"
                      aria-hidden
                    />

                    <span className="relative flex h-full flex-col p-4 md:p-5">
                      <span className="flex items-start justify-between">
                        <span
                          className={cn(
                            'font-mono text-[10px] tracking-[0.2em] transition-colors duration-500',
                            isFocused ? 'text-accent' : 'text-faint',
                          )}
                        >
                          {ch.num} / {String(total).padStart(2, '0')}
                        </span>
                        <span
                          className={cn(
                            'grid h-7 w-7 place-items-center rounded-full border transition-colors duration-500',
                            isFocused ? 'border-accent text-accent' : 'border-edge text-faint',
                          )}
                          aria-hidden
                        >
                          {ch.icon === 'github-mark' ? (
                            <Github className="h-3.5 w-3.5" />
                          ) : (
                            <Icon name={ch.icon} size={13} />
                          )}
                        </span>
                      </span>

                      <span className="mt-auto">
                        <span
                          className={cn(
                            'block font-display font-bold uppercase leading-none tracking-[0.04em] transition-all duration-500',
                            isMobile ? 'text-lg' : 'text-[clamp(1rem,1.6vw,1.45rem)]',
                            isFocused ? 'text-ink' : 'text-muted',
                          )}
                        >
                          {ch.label}
                        </span>
                        <span
                          className={cn(
                            'mt-2 block truncate text-[12px] leading-snug transition-colors duration-500',
                            isFocused ? 'text-muted' : 'text-faint/70',
                          )}
                        >
                          {ch.value}
                        </span>
                      </span>

                      <span
                        className={cn(
                          'mt-3 block h-px bg-edge transition-all duration-500',
                          isFocused ? 'bg-accent/70' : '',
                        )}
                        aria-hidden
                      />
                      <span
                        className={cn(
                          'mt-2 font-mono text-[9px] uppercase tracking-[0.22em] transition-colors duration-500',
                          isFocused ? 'text-accent' : 'text-faint/60',
                        )}
                      >
                        {ch.glyph} · {t(mode, 'contact.shelfEnter')}
                      </span>
                    </span>

                    <span
                      className="pointer-events-none absolute inset-x-0 bottom-0 h-3 bg-gradient-to-t from-black/40 to-transparent"
                      aria-hidden
                    />
                  </motion.button>
                )
              })}
            </motion.div>
          </div>

          {/* ---------- Detail plate (in flow, viewport-bounded) ---------- */}
          <AnimatePresence>
            {active && selected !== null && (
              <motion.aside
                key={active.kind}
                ref={panelRef}
                role="dialog"
                aria-modal="false"
                aria-label={`${active.label} — ${active.heading}`}
                initial={{ opacity: 0, x: reduced ? 0 : isMobile ? 0 : 28, y: reduced ? 0 : isMobile ? 16 : 0 }}
                animate={{ opacity: 1, x: 0, y: 0 }}
                exit={{
                  opacity: 0,
                  x: reduced ? 0 : 16,
                  transition: { duration: reduced ? 0.15 : 0.4, ease: CAMERA_EASE },
                }}
                transition={{ duration: reduced ? 0.2 : 0.7, delay: reduced ? 0 : 0.3, ease: CAMERA_EASE }}
                className="relative z-20 min-w-0"
              >
                <StaggerPanel>
                  <div
                    className="overflow-y-auto overscroll-contain pr-1"
                    style={{
                      maxHeight: isMobile
                        ? 'min(62dvh, 560px)'
                        : 'min(calc(100dvh - 12rem), 640px)',
                    }}
                  >
                    <PanelBlock>
                      <p className="eyebrow">
                        {active.num} — {active.label}
                      </p>
                      <h3 className="mt-3 font-display text-3xl font-bold leading-[1.05] tracking-[-0.02em] text-ink md:text-4xl">
                        {active.heading}
                      </h3>
                      <p className="mt-4 text-[15px] leading-relaxed text-muted">{active.detail}</p>
                      <p className="mt-5 break-all border-l-2 border-accent pl-3 font-mono text-[13px] text-accent2">
                        {active.value}
                      </p>
                    </PanelBlock>

                    <PanelBlock>
                      <div className="mt-7 flex flex-wrap items-center gap-3">
                        {active.kind === 'terminal' ? (
                          <button type="button" className={SHELF_CTA_CLASS} onClick={openTerminal}>
                            <Icon name="terminal" size={15} />
                            {active.cta}
                          </button>
                        ) : active.kind === 'email' ? (
                          <a className={SHELF_CTA_CLASS} href={active.href}>
                            <Icon name="send" size={15} />
                            {active.cta}
                          </a>
                        ) : (
                          <a
                            className={SHELF_CTA_CLASS}
                            href={active.href}
                            {...(active.external
                              ? { target: '_blank', rel: 'noopener noreferrer' }
                              : {})}
                          >
                            <Icon name="arrow-up-right" size={15} />
                            {active.cta}
                          </a>
                        )}
                      </div>
                    </PanelBlock>

                    {active.kind === 'email' && profile.email && (
                      <form onSubmit={onSubmit} className="mt-8 border-t border-edge pt-6">
                        <div className="space-y-5">
                          <label className="block">
                            <span className="eyebrow">{t(mode, 'contact.yourName')}</span>
                            <input
                              required
                              value={form.name}
                              onChange={(e) => setForm({ ...form, name: e.target.value })}
                              placeholder={t(mode, 'contact.placeholderName')}
                              className="mt-2 w-full border-b border-edge bg-transparent pb-2 pt-1 text-[15px] text-ink placeholder:text-faint transition-colors focus:border-accent focus:outline-none"
                            />
                          </label>
                          <label className="block">
                            <span className="eyebrow">{t(mode, 'contact.yourEmail')}</span>
                            <input
                              required
                              type="email"
                              value={form.email}
                              onChange={(e) => setForm({ ...form, email: e.target.value })}
                              placeholder={t(mode, 'contact.placeholderEmail')}
                              className="mt-2 w-full border-b border-edge bg-transparent pb-2 pt-1 text-[15px] text-ink placeholder:text-faint transition-colors focus:border-accent focus:outline-none"
                            />
                          </label>
                          <label className="block">
                            <span className="eyebrow">{t(mode, 'contact.theProblem')}</span>
                            <textarea
                              required
                              rows={3}
                              value={form.message}
                              onChange={(e) => setForm({ ...form, message: e.target.value })}
                              placeholder={t(mode, 'contact.placeholderMsg')}
                              className="mt-2 w-full resize-none border-b border-edge bg-transparent pb-2 pt-1 text-[15px] text-ink placeholder:text-faint transition-colors focus:border-accent focus:outline-none"
                            />
                          </label>
                        </div>
                        <p className="mt-3 font-mono text-[9px] uppercase tracking-[0.2em] text-faint">
                          {t(mode, 'contact.opensClient')}
                        </p>
                        <button type="submit" className={cn(SHELF_GHOST_CLASS, 'mt-4')}>
                          <Icon name="send" size={14} />
                          {t(mode, 'contact.sendMessage')}
                        </button>
                      </form>
                    )}

                    <div className="mt-8 flex items-center justify-between gap-3 border-t border-edge pt-5">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => step(-1)}
                          aria-label={t(mode, 'contact.shelfPrev')}
                          className="grid h-9 w-9 place-items-center rounded-full border border-edge text-muted transition-colors hover:border-edge-strong hover:text-accent"
                        >
                          <Icon name="arrow-left" size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => step(1)}
                          aria-label={t(mode, 'contact.shelfNext')}
                          className="grid h-9 w-9 place-items-center rounded-full border border-edge text-muted transition-colors hover:border-edge-strong hover:text-accent"
                        >
                          <Icon name="arrow-right" size={14} />
                        </button>
                        <span className="ml-2 font-mono text-[11px] tracking-[0.18em] text-faint">
                          {active.num} / {String(total).padStart(2, '0')}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={exitShelf}
                        className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.2em] text-muted transition-colors hover:text-accent"
                      >
                        <Icon name="arrow-left" size={12} />
                        {t(mode, 'contact.shelfBack')}
                      </button>
                    </div>
                  </div>
                </StaggerPanel>
              </motion.aside>
            )}
          </AnimatePresence>
        </div>

        {/* Availability — below the wall, always in flow. */}
        <div className="mt-10 flex flex-wrap items-baseline justify-between gap-4 border-t border-edge pt-6">
          <div>
            <p className="eyebrow">{t(mode, 'contact.labelAvailability')}</p>
            <p className="mt-2 font-display text-lg font-semibold text-accent">
              {profile.availability}
            </p>
          </div>
          <p className="max-w-sm text-sm leading-relaxed text-muted">
            {t(mode, 'contact.shelfAvailabilityNote')}
          </p>
        </div>
      </div>
    </section>
  )
}

/** Staggered children reveal for the detail plate. */
function StaggerPanel({ children }: { children: React.ReactNode }) {
  return (
    <motion.div
      initial="hidden"
      animate="show"
      variants={{
        hidden: {},
        show: { transition: { staggerChildren: 0.09, delayChildren: 0.08 } },
      }}
      className="h-full rounded-[4px] border border-edge-strong bg-[#22303d]/95 p-6 shadow-[0_30px_70px_-24px_rgba(0,0,0,0.8)] backdrop-blur-sm md:p-7"
    >
      {children}
    </motion.div>
  )
}

/** Panel block — the stagger unit. Direct children of StaggerPanel inherit. */
function PanelBlock({ children }: { children: React.ReactNode }) {
  return (
    <motion.div
      variants={{
        hidden: { opacity: 0, y: 14 },
        show: { opacity: 1, y: 0, transition: { duration: 0.55, ease: CAMERA_EASE } },
      }}
    >
      {children}
    </motion.div>
  )
}
