/**
 * The Digital Twin orchestrator.
 *
 * `twinReply(message, ctx)` answers as Himanshu by retrieving the best
 * matching section from `knowledge/*.md` and composing it in his voice.
 *
 * Offline-first and zero-key: the local engine answers from the knowledge
 * files. If `VITE_AI_ENDPOINT` + `VITE_AI_API_KEY` are configured, it instead
 * sends the persona + knowledge as the system prompt and delegates to the
 * remote model (same POST contract as the old assistant), falling back to
 * the local engine if the remote call fails.
 */
import { knowledgeSections } from './knowledge'
import { bestMatch } from './match'
import { fill, linksFor, chipsFor } from './compose'
import { fallbackReply, greeting } from './persona'
import type { TwinContext, TwinReply } from './types'

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function remoteTwin(message: string, ctx: TwinContext): Promise<{ text: string; source?: string } | null> {
  // Call the server-side endpoint — never expose the secret.
  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message,
        history: ctx.history.slice(-8).map((h) => ({ role: h.role, text: h.text })),
        topic: ctx.topic ?? null,
      }),
    })
    if (!res.ok) {
      // Return null so fallback activates; do not leak details to UI
      return null
    }
    const data = (await res.json()) as { text?: string; error?: string; code?: string }
    if (data.text && typeof data.text === 'string') {
      return { text: data.text.trim(), source: 'remote' }
    }
    return null
  } catch {
    return null
  }
}

/** Answer one user message as the digital twin. */
export async function twinReply(message: string, ctx: TwinContext): Promise<TwinReply> {
  // A little human-ish latency so the typing indicator reads naturally.
  await delay(400 + Math.random() * 400)

  const input = message.trim()
  if (!input) return { text: greeting(ctx.recruiter), topic: null }

  const remote = await remoteTwin(input, ctx)
  if (remote && remote.text) {
    // Remote responded successfully — do NOT pretend it came from local knowledge.
    return { text: remote.text, links: undefined, chips: undefined, topic: null, source: 'remote' }
  }

  // Local knowledge fallback is transparent: the UI will indicate when local is used.
  const { section, followUp } = bestMatch(input, knowledgeSections, ctx.topic)

  // The no-fabrication guardrail: if nothing matched, the fallback says so
  // plainly instead of inventing an answer.
  if (!section) return { ...fallbackReply(), source: 'local' }

  const content = fill(section.content)
  const text = followUp
    ? `Sure, here's a bit more on that:\n\n${content}`
    : content

  return {
    text,
    links: linksFor(section),
    chips: chipsFor(section),
    topic: section.id,
    source: 'local',
  }
}
