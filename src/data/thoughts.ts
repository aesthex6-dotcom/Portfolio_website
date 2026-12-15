/**
 * ─────────────────────────────────────────────────────────────
 *  UPCOMING PROJECTS — the rotating preview stack.
 *
 *  Real projects currently in development: One Day Twin and
 *  Reddit for MANIT. Stacks verified against each project's own
 *  repository (package.json / README). The stack renders however
 *  many entries exist. Completed work belongs in `projects.ts`.
 * ─────────────────────────────────────────────────────────────
 */

export interface ThoughtNote {
  /** Stable id, also used as the React key. */
  id: string
  /** 01-based project number, rendered on every card. */
  num: string
  /** IN DEVELOPMENT · PLANNED · EXPERIMENTAL */
  category: string
  title: string
  description: string
  /** Optional verified technology stack line. */
  stack?: string
  /** Optional honest status line (no invented dates). */
  status?: string
}

export const thoughtNotes: ThoughtNote[] = [
  {
    id: 'one-day-twin',
    num: '01',
    category: 'IN DEVELOPMENT',
    title: 'One Day Twin',
    description:
      'A platform where users log their daily activities and discover people around the world with similar daily routines.',
    stack: 'React, TypeScript, Vite, Supabase',
  },
  {
    id: 'reddit-for-manit',
    num: '02',
    category: 'IN DEVELOPMENT / EXPERIMENTAL',
    title: 'Reddit for MANIT',
    description:
      'A community platform concept for MANIT students. Development is incomplete; it is not launched or fully functional.',
    stack: 'React 18, Next.js 14, TypeScript, Tailwind CSS 3.4, Fastify, PostgreSQL, Drizzle ORM',
  },
]
