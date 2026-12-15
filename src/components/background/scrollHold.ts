import { motionValue } from 'framer-motion'

/**
 * Scroll hold for the global background mechanism (EngineeredField).
 *
 * While a pinned scroll experience (Thoughts) owns the wheel/touch scroll,
 * the background must not respond to that scroll. Thoughts sets this to the
 * current *global* scroll progress when the pin engages and back to `null`
 * when it releases (either direction). EngineeredField freezes at the held
 * value while non-null, then eases forward to the live progress on release —
 * no teleport, no reset.
 */
export const backgroundScrollHold = motionValue<number | null>(null)
