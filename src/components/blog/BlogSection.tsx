import { useEffect, useRef, useState } from 'react'
import {
  motion,
  useMotionValue,
  useScroll,
  useSpring,
  useTransform,
  type MotionValue,
} from 'framer-motion'
import { Link } from 'react-router-dom'
import { blogPosts } from '@/data/blog'
import { thoughtNotes, type ThoughtNote } from '@/data/thoughts'
import { formatDate } from '@/lib/utils'
import { SectionHeading } from '@/components/ui/SectionHeading'
import { Reveal } from '@/components/ui/Reveal'
import { useUI } from '@/store/ui'
import { t } from '@/lib/i18n'
import { Icon } from '@/components/ui/Icon'
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { cn } from '@/lib/utils'
import { backgroundScrollHold } from '@/components/background/scrollHold'

/* ------------------------------------------------------------------ */
/*  UPCOMING PROJECTS — a physical stack of project preview cards.     */
/*                                                                     */
/*  Desktop: the heading + stack pin (CSS sticky) while scroll crosses */
/*  a tall track. Progress maps through DWELL windows (card rests      */
/*  briefly at the front) into a continuous pose function of           */
/*  (cardIndex − scrollPos):                                           */
/*    · ahead of the front  → parked behind at a depth slot            */
/*    · at the front        → full pose, dominant                      */
/*    · leaving             → rotates away around an offset pivot      */
/*                            (rotateX + rotateY + translateZ back),   */
/*                            crosses BEHIND the waiting stack, then   */
/*                            slides underneath to the back slot       */
/*    · passed              → parked at the back of the stack          */
/*  The stack lives in a preserve-3d scene so depth is real geometry:  */
/*  translateZ orders the cards, zIndex only breaks ties.              */
/*                                                                     */
/*  While pinned, the global background mechanism (EngineeredField)   */
/*  is held frozen at its engage progress via `backgroundScrollHold`   */
/*  so preview-turning scroll never advances it.                          */
/*                                                                     */
/*  Scrolling is never trapped: the track is finite, reversing is a    */
/*  pure function of progress, and release is natural at both ends.    */
/*                                                                     */
/*  Mobile / reduced-motion: same deck, calmer poses, short unpinned   */
/*  pass driven by native page scroll (background hold NOT engaged —   */
/*  there is no pin, so the page scroll is real reading scroll).       */
/* ------------------------------------------------------------------ */

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const lerp = (a: number, b: number, k: number) => a + (b - a) * k
const smooth = (k: number) => {
  const c = clamp01(k)
  return c * c * (3 - 2 * c)
}

/** Progress → sequence position with dwell windows. */
function makePosMapper(total: number) {
  const seg = 1 / total
  const dwell = seg * 0.4 // 40% of each segment: card rests at front
  return (p: number) => {
    const i = Math.min(total - 1, Math.floor(p / seg))
    const within = p - i * seg
    const t = clamp01((within - dwell) / (seg - dwell)) // 0 in dwell, 0..1 in turn
    return i + smooth(t)
  }
}

interface Pose {
  rotateX: number
  rotateY: number
  rotate: number
  x: number
  y: number
  z: number
  scale: number
  opacity: number
}

/** Slot 0 = front/foreground. Slots 1–4 = parked behind, front to back. */
const SLOTS: Pose[] = [
  { rotateX: 0, rotateY: 0, rotate: 0, x: 0, y: 0, z: 0, scale: 1, opacity: 1 },
  { rotateX: -4, rotateY: 3, rotate: -2.2, x: -12, y: 12, z: -56, scale: 0.97, opacity: 0.97 },
  { rotateX: -5, rotateY: -2, rotate: 1.6, x: 9, y: 22, z: -112, scale: 0.94, opacity: 0.9 },
  { rotateX: -6, rotateY: 1.5, rotate: -1.1, x: -5, y: 32, z: -168, scale: 0.91, opacity: 0.8 },
  { rotateX: -7, rotateY: -1, rotate: 0.8, x: 4, y: 40, z: -224, scale: 0.88, opacity: 0.7 },
]

function blendPose(a: Pose, b: Pose, k: number): Pose {
  return {
    rotateX: lerp(a.rotateX, b.rotateX, k),
    rotateY: lerp(a.rotateY, b.rotateY, k),
    rotate: lerp(a.rotate, b.rotate, k),
    x: lerp(a.x, b.x, k),
    y: lerp(a.y, b.y, k),
    z: lerp(a.z, b.z, k),
    scale: lerp(a.scale, b.scale, k),
    opacity: lerp(a.opacity, b.opacity, k),
  }
}

function slotPose(depth: number, total: number): Pose {
  const maxDepth = Math.max(1, total - 1)
  const d = clamp(depth, 0, maxDepth)
  const lo = Math.floor(d)
  const hi = Math.min(maxDepth, lo + 1)
  const k = smooth(d - lo)
  const a = SLOTS[Math.min(lo, SLOTS.length - 1)]
  const b = SLOTS[Math.min(hi, SLOTS.length - 1)]
  return blendPose(a, b, k)
}

/**
 * Continuous pose for card `index` at scroll position `pos`
 * (pos = i means card i is exactly at the front).
 *
 * The leaving card is the whole trick: it must end up BEHIND the stack,
 * not parked in front of it. Three beats in one f∈[0,1] window:
 *   0.00–0.35  pivot lift — rotateX/rotateY away around an offset top
 *              origin, translateZ backward, slight rise. Still front.
 *   0.35–0.65  crossing — translateZ drives it behind the waiting
 *              cards (real depth), rotation eases back toward slot
 *              values, it drifts up/over the top edge of the stack.
 *   0.65–1.00  settling — translateZ continues to the first slot depth,
 *              rotate/x/y/scale/opacity blend into slot 1, so it lands
 *              as the new front-most waiting card — underneath.
 * For f>1 the card is on the back rail: slotPose(min(f, total-1)).
 *
 * `calm` (mobile / reduced motion) shrinks the pivot and the Z travel;
 * the front-to-back ordering is unchanged.
 */
function poseAt(index: number, pos: number, total: number, calm: boolean): Pose & { zIndex: number } {
  const f = pos - index // <0 waiting behind · 0 front · >0 leaving/passed

  const damp = (p: Pose): Pose =>
    calm
      ? {
          ...p,
          rotateX: p.rotateX * 0.4,
          rotateY: p.rotateY * 0.4,
          rotate: p.rotate * 0.5,
          x: p.x * 0.5,
          y: p.y * 0.6,
          z: p.z * 0.45,
        }
      : p

  if (f < 0) {
    return { ...damp(slotPose(-f, total)), zIndex: 100 - Math.round(-f * 10) }
  }

  if (f <= 1) {
    const liftX = calm ? 20 : 46
    const liftY = calm ? 8 : 22
    const backZ = calm ? -70 : -150 // the crossing: behind every waiter
    const slot1 = slotPose(1, total)
    const t = f

    // Beats
    const liftK = smooth(clamp01(t / 0.35))
    const crossK = smooth(clamp01((t - 0.3) / 0.4))
    const settleK = smooth(clamp01((t - 0.6) / 0.4))

    // Rotation: peaks mid-lift around the offset pivot, then unwinds
    // toward slot-1 values as the card travels behind.
    const rotX = lerp(lerp(0, -liftX, liftK), slot1.rotateX, crossK)
    const rotY = lerp(lerp(0, -liftY, liftK), slot1.rotateY, crossK)

    // Depth: front → behind the stack → slot-1 depth. Monotonic.
    const zMid = lerp(0, backZ, crossK)
    const z = lerp(zMid, slot1.z, settleK)

    // Position: small rise over the top edge while crossing, then it
    // drops into the slot offset underneath the new front card.
    const rise = Math.sin(clamp01((t - 0.28) / 0.44) * Math.PI) // bell 0→1→0
    const y = lerp(0, slot1.y, settleK) - (calm ? 10 : 26) * rise

    const base: Pose = {
      rotateX: rotX,
      rotateY: rotY,
      rotate: lerp(0, slot1.rotate, settleK),
      x: lerp(0, slot1.x, settleK),
      y,
      z,
      scale: lerp(1, slot1.scale, settleK),
      opacity: lerp(1, slot1.opacity, settleK),
    }
    return { ...damp(base), zIndex: 100 - Math.round(f * 24) }
  }

  return { ...damp(slotPose(Math.min(f, Math.max(1, total - 1)), total)), zIndex: 100 - Math.round(f * 10) }
}

function NoteCardFace({ note, front }: { note: ThoughtNote; front: boolean }) {
  return (
    <div
      className={cn(
        'relative flex h-full w-full flex-col overflow-hidden rounded-[3px] text-left',
        'shadow-[0_2px_0_rgba(255,166,73,0.14)_inset,0_24px_50px_-16px_rgba(0,0,0,0.75)]',
        front ? 'bg-[#2a3a48]' : 'bg-[#24323f]',
      )}
      style={{ backfaceVisibility: 'hidden' }}
    >
      {/* Paper tooth — a whisper of texture, not a pattern. */}
      <span
        className="pointer-events-none absolute inset-0 opacity-[0.05]"
        style={{
          backgroundImage:
            'repeating-linear-gradient(0deg, rgba(255,243,227,0.6) 0 1px, transparent 1px 5px)',
        }}
        aria-hidden
      />
      {/* Hairline frame — the plate is sealed. */}
      <span className="pointer-events-none absolute inset-3 border border-edge" aria-hidden />
      <span className="pointer-events-none absolute left-3 top-3 h-3 w-3 border-l border-t border-edge-strong" aria-hidden />
      <span className="pointer-events-none absolute right-3 top-3 h-3 w-3 border-r border-t border-edge-strong" aria-hidden />
      <span className="pointer-events-none absolute bottom-3 left-3 h-3 w-3 border-b border-l border-edge-strong" aria-hidden />
      <span className="pointer-events-none absolute bottom-3 right-3 h-3 w-3 border-b border-r border-edge-strong" aria-hidden />

      <div className="relative flex flex-1 flex-col px-8 py-9 md:px-12 md:py-12">
        <div className="flex items-start justify-between">
          <p className="font-mono text-[10px] uppercase tracking-[0.28em] text-accent">
            {note.category}
          </p>
          <p className="font-display text-2xl leading-none text-faint/25 md:text-3xl">
            {note.num}
          </p>
        </div>

        <h3 className="mt-10 font-display text-[clamp(1.9rem,4.5vw,3.4rem)] font-bold leading-[1.04] tracking-[-0.03em] text-ink md:mt-14">
          {note.title}
        </h3>
        <p className="mt-5 max-w-md text-[15px] leading-relaxed text-muted md:text-base">
          {note.description}
        </p>

        <div className="mt-auto flex items-end justify-between pt-10">
          <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-faint">
            {note.stack ?? note.status ?? 'Upcoming project'}
          </p>
          <span className="h-px w-16 bg-edge-strong md:w-24" aria-hidden />
        </div>
      </div>
    </div>
  )
}

interface StackCardProps {
  note: ThoughtNote
  index: number
  /** Sequence position (0..total-1) as a MotionValue — already dwell-mapped. */
  pos: MotionValue<number>
  total: number
  front: boolean
  calm: boolean
  label: string
}

function StackCard({ note, index, pos, total, front, calm, label }: StackCardProps) {
  const rotateX = useTransform(pos, (p) => poseAt(index, p, total, calm).rotateX)
  const rotateY = useTransform(pos, (p) => poseAt(index, p, total, calm).rotateY)
  const rotate = useTransform(pos, (p) => poseAt(index, p, total, calm).rotate)
  const x = useTransform(pos, (p) => poseAt(index, p, total, calm).x)
  const y = useTransform(pos, (p) => poseAt(index, p, total, calm).y)
  const z = useTransform(pos, (p) => poseAt(index, p, total, calm).z)
  const scale = useTransform(pos, (p) => poseAt(index, p, total, calm).scale)
  const opacity = useTransform(pos, (p) => poseAt(index, p, total, calm).opacity)
  const zIndex = useTransform(pos, (p) => poseAt(index, p, total, calm).zIndex)

  return (
    <motion.article
      aria-label={label}
      aria-hidden={!front}
      style={{
        rotateX,
        rotateY,
        rotate,
        x,
        y,
        z,
        scale,
        opacity,
        zIndex,
        transformOrigin: '50% 18%',
        transformStyle: 'preserve-3d',
        willChange: 'transform, opacity',
      }}
      className="absolute inset-0"
    >
      <NoteCardFace note={note} front={front} />
    </motion.article>
  )
}

/** Smoothed fallback position for the short mobile / reduced-motion pass. */
function useFallbackPos(
  target: { current: HTMLElement | null },
  enabled: boolean,
  total: number,
) {
  const pos = useMotionValue(0)
  const { scrollYProgress } = useScroll({ target, offset: ['start end', 'end start'] })
  const smoothP = useSpring(scrollYProgress, { stiffness: 90, damping: 24, mass: 0.6 })
  const toPos = makePosMapper(total)

  useEffect(() => {
    if (!enabled) return
    const unsub = smoothP.on('change', (v) => pos.set(toPos(clamp01(v))))
    return () => unsub()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, smoothP, pos, total])

  return pos
}

function ThoughtsStack() {
  const { mode } = useUI()
  const reduced = usePrefersReducedMotion()
  const isMobile = useMediaQuery('(max-width: 767px)')
  const simple = reduced || isMobile
  const notes = thoughtNotes
  const total = notes.length

  const sectionRef = useRef<HTMLElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)

  const toPos = makePosMapper(total)

  /* Desktop pinned track. IMPORTANT: useScroll with no target = page progress
     0..1 measured over the *whole document*, NOT 0..1 over the track. We
     derive the track's own 0..1 from the pinned element: progress = the
     fraction of the track that has passed through the viewport, i.e.
     (scrollY − trackTop) / (trackHeight − viewportHeight). The sticky stage
     is in view exactly over that range, so progress 0 = pin just engaged,
     1 = pin about to release. */
  const { scrollYProgress: pageProgress } = useScroll()
  const trackProgress = useMotionValue(0)
  useEffect(() => {
    if (simple) return
    const measure = () => {
      const track = trackRef.current
      if (!track) return
      const vh = window.innerHeight
      const top = track.getBoundingClientRect().top + window.scrollY
      const span = Math.max(1, track.offsetHeight - vh)
      trackProgress.set(clamp01((window.scrollY - top) / span))
    }
    measure()
    const unsub = pageProgress.on('change', measure)
    const onResize = () => measure()
    window.addEventListener('resize', onResize)
    return () => {
      unsub()
      window.removeEventListener('resize', onResize)
    }
  }, [simple, pageProgress, trackProgress])

  const scrollPos = useTransform(trackProgress, (p) => toPos(clamp01(p)))

  const fallbackPos = useFallbackPos(sectionRef, simple, total)
  const pos = simple ? fallbackPos : scrollPos

  /* Freeze the global background while the pin owns the scroll. Engage when
     the sticky stage first fills the viewport, release when it leaves
     (either direction). Holding the *page* progress at the engage moment
     keeps the packet/rings still through the whole sequence. */
  useEffect(() => {
    if (simple) return
    let held = false
    const check = () => {
      const track = trackRef.current
      if (!track) return
      const r = track.getBoundingClientRect()
      const inPin = r.top <= 0 && r.bottom >= window.innerHeight
      if (inPin && !held) {
        held = true
        backgroundScrollHold.set(pageProgress.get())
      } else if (!inPin && held) {
        held = false
        backgroundScrollHold.set(null)
      }
    }
    check()
    const unsub = pageProgress.on('change', check)
    const onResize = () => check()
    window.addEventListener('resize', onResize)
    return () => {
      unsub()
      window.removeEventListener('resize', onResize)
      if (held) backgroundScrollHold.set(null)
    }
  }, [simple, pageProgress])

  const [activeIndex, setActiveIndex] = useState(0)
  useEffect(() => {
    const unsub = pos.on('change', (v) => {
      const next = Math.min(total - 1, Math.max(0, Math.round(v)))
      setActiveIndex((prev) => (prev === next ? prev : next))
    })
    return () => unsub()
  }, [pos, total])

  const active = notes[activeIndex]
  const counter = `${active.num} ${t(mode, 'blog.noteOf')} ${String(total).padStart(2, '0')}`
  const notesAria = `${t(mode, 'blog.note')} ${active.num}: ${active.title} — ${active.category}`

  const cardLabel = (note: ThoughtNote) =>
    `${t(mode, 'blog.note')} ${note.num}: ${note.title}`

  const heading = (
    <SectionHeading
      numeral="07"
      eyebrow={t(mode, 'blog.title')}
      titleLines={[t(mode, 'blog.titleLines1'), t(mode, 'blog.titleLines2')]}
      description={t(mode, 'blog.subtitle')}
      amplifyMark
      className="mb-10 md:mb-12"
    />
  )

  const stack = (calm: boolean, height: string, perspective: number) => (
    <div
      className="relative"
      style={{ height, perspective, transformStyle: 'preserve-3d' }}
      role="group"
      aria-roledescription="carousel"
      aria-label={t(mode, 'blog.notesLabel')}
    >
      {notes.map((note, i) => (
        <StackCard
          key={note.id}
          note={note}
          index={i}
          pos={pos}
          total={total}
          front={i === activeIndex}
          calm={calm}
          label={cardLabel(note)}
        />
      ))}
    </div>
  )

  const counterRow = (hintKey: 'blog.stackKicker' | 'blog.stackHint') => (
    <div className="mt-8 flex items-center justify-between gap-4 md:mt-10">
      <div className="flex items-center gap-3">
        <span className="font-mono text-xs tracking-[0.18em] text-ink">{counter}</span>
        <span className="h-px w-16 bg-edge-strong" aria-hidden />
        <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-faint">
          {active.category}
        </span>
      </div>
      <p className="hidden font-mono text-[10px] uppercase tracking-[0.2em] text-faint md:block">
        {t(mode, hintKey)}
      </p>
    </div>
  )

  return (
    /* overflow-x-clip, NOT overflow-hidden: overflow:hidden on an ancestor
       creates a scroll box and breaks position:sticky — the old bug. */
    <section id="blog" ref={sectionRef} className="scene overflow-x-clip">
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 60% 45% at 50% 115%, rgba(255,166,73,0.05), transparent)',
        }}
        aria-hidden
      />

      {simple ? (
        <div className="container-site relative">
          {heading}
          <div className="mx-auto max-w-xl">
            {stack(true, 'min(58vh, 430px)', 1200)}
            {counterRow('blog.stackHint')}
            <span className="sr-only" role="status">
              {notesAria}
            </span>
          </div>
        </div>
      ) : (
        /* Desktop: heading lives INSIDE the sticky viewport so the whole
           section genuinely stays fixed for the full sequence. The track
           is the only scroll distance; nothing before it scrolls away. */
        <div ref={trackRef} style={{ height: `${total * 100}vh` }} className="relative">
          <div className="sticky top-0 flex h-screen flex-col justify-center overflow-hidden py-24">
            <div className="container-site relative w-full">
              {heading}
              <div className="mx-auto w-full max-w-3xl px-2">
                {stack(false, 'min(58vh, 520px)', 1400)}
                {counterRow('blog.stackKicker')}
                <span className="sr-only" role="status">
                  {notesAria}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

export function BlogSection() {
  // Real published posts (none today) keep the classic index list;
  // the preview stack is the "upcoming projects" surface until then.
  if (blogPosts.length > 0) {
    return <PublishedThoughts />
  }
  return <ThoughtsStack />
}

function PublishedThoughts() {
  const { mode } = useUI()
  return (
    <section id="blog" className="scene">
      <div className="container-site">
        <SectionHeading
          numeral="07"
          eyebrow={t(mode, 'blog.title')}
          titleLines={[t(mode, 'blog.titleLines1'), t(mode, 'blog.titleLines2')]}
          description={t(mode, 'blog.subtitle')}
          amplifyMark
        />
        <ol className="rule-list">
          {blogPosts.map((post, i) => (
            <li key={post.slug}>
              <Reveal direction="left">
                <Link
                  to={`/blog/${post.slug}`}
                  className="rule-row group grid-cols-[auto_1fr_auto] w-full text-left"
                >
                  <span className="font-mono text-[11px] text-faint transition-colors duration-500 group-hover:text-accent">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <span className="block">
                    <span className="flex flex-wrap items-baseline gap-x-3">
                      <h3 className="font-display text-xl font-semibold tracking-[-0.02em] text-ink transition-transform duration-500 ease-out group-hover:translate-x-1 md:text-2xl">
                        {post.title}
                      </h3>
                      <span className="font-mono text-[11px] text-faint">
                        {formatDate(post.date, {
                          year: 'numeric',
                          month: 'short',
                          day: 'numeric',
                        })}
                        {' · '}
                        {post.readingTime}
                      </span>
                    </span>
                    <span className="mt-1.5 block max-w-2xl text-sm leading-relaxed text-muted md:text-[15px]">
                      {post.excerpt}
                    </span>
                    {post.tags.length > 0 && (
                      <span className="mt-3 block font-mono text-[11px] text-faint">
                        {post.tags.join(' · ')}
                      </span>
                    )}
                  </span>
                  <Icon
                    name="arrow-up-right"
                    size={18}
                    className="text-faint transition-all duration-500 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-accent"
                  />
                </Link>
              </Reveal>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}
