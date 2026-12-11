/**
 * Server-side endpoint for the AI Twin chatbot.
 * Serverless (Vercel). No secret reaches the browser.
 * Only the explicitly free model is permitted.
 */
// Replicates persona/knowledge prompt logic directly to avoid build-time
// import issues with uncompiled source under serverless runtime.
// Profile values inlined to avoid server-side asset/import errors.
const PROFILE_NAME = 'Himanshu Arya';
const PROFILE_FIRST_NAME = 'Himanshu';
const PROFILE_DEGREE = 'B.Tech in Electronics & Communication Engineering';
const PROFILE_SCHOOL = 'Maulana Azad National Institute of Technology (MANIT), Bhopal';
const PROFILE_AGE = 18;
const MAX_MESSAGE_LENGTH = 2000;

// Inline types avoid dependency on @vercel/node package.
interface VercelRequest { method?: string; headers: Record<string, unknown>; body?: unknown; query?: Record<string, unknown>; socket?: { remoteAddress?: string } }
interface VercelResponse { status: (code: number) => VercelResponse; json: (obj: unknown) => VercelResponse; setHeader: (k: string, v: string) => void; end: () => void }

const ALLOWED_MODEL = 'openai/gpt-oss-120b';
const MAX_HISTORY = 10;
const MAX_TOKENS = 500;
const UPSTREAM_TIMEOUT_MS = 25000; // fits within Vercel's ~10s-30s serverless windows for small models; not arbitrary 10s

// Best-effort in-memory rate limiter (not durable across instances).
// Documented clearly per requirements.
const rateMap = new Map<string, { count: number; reset: number }>();
function checkRate(ip: string): { allowed: boolean; retryAfter?: number } {
  const now = Date.now();
  const windowMs = 60_000; // 1 minute window
  const maxReq = 10;
  const entry = rateMap.get(ip);
  if (!entry || now > entry.reset) {
    rateMap.set(ip, { count: 1, reset: now + windowMs });
    return { allowed: true };
  }
  if (entry.count >= maxReq) {
    return { allowed: false, retryAfter: Math.ceil((entry.reset - now) / 1000) };
  }
  entry.count += 1;
  return { allowed: true };
}

function sanitizeString(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // CORS basics (optional, safe for portfolio use)
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  // Handle preflight before rejecting non-POST requests.
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  // Only POST
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed', code: 'METHOD_NOT_ALLOWED' });
    return;
  }

  // Best-effort rate limit (in-memory, not global/durable)
  const ip = (req.headers['x-forwarded-for'] as string) || (req.socket?.remoteAddress || 'unknown');
  const rate = checkRate(ip);
  if (!rate.allowed) {
    res.status(429).json({ error: 'Too many requests. Please slow down.', code: 'RATE_LIMITED', retryAfter: rate.retryAfter });
    return;
  }

  // Secret: server-side only
  const apiKey = process.env.GROQ_API_KEY;
  const modelEnv = process.env.GROQ_MODEL;

  if (!apiKey || typeof apiKey !== 'string') {
    res.status(500).json({ error: 'Server configuration error: API key missing.', code: 'CONFIG_ERROR' });
    return;
  }

  if (!modelEnv || modelEnv !== ALLOWED_MODEL) {
    // Never fall back to a different model. Return clear config error.
    res.status(500).json({ error: 'Server configuration error: required model is misconfigured.', code: 'MODEL_MISMATCH', detail: 'Expected openai/gpt-oss-120b.' });
    return;
  }

  // Validate body
  let body: unknown;
  try {
    body = JSON.parse(typeof req.body === 'string' ? req.body : JSON.stringify(req.body));
  } catch {
    res.status(400).json({ error: 'Invalid JSON body.', code: 'BAD_REQUEST' });
    return;
  }

  if (!body || typeof body !== 'object') {
    res.status(400).json({ error: 'Invalid request body.', code: 'BAD_REQUEST' });
    return;
  }

  const msgObj = body as Record<string, unknown>;
  const message = sanitizeString(msgObj.message);

  if (!message) {
    res.status(400).json({ error: 'Message is required and must not be empty.', code: 'EMPTY_MESSAGE' });
    return;
  }
  if (message.length > MAX_MESSAGE_LENGTH) {
    res.status(400).json({ error: `Message exceeds ${MAX_MESSAGE_LENGTH} characters.`, code: 'MESSAGE_TOO_LONG' });
    return;
  }

  // Validate history (minimal, necessary context only)
  let history: unknown[] = [];
  if (msgObj.history !== undefined) {
    if (!Array.isArray(msgObj.history)) {
      res.status(400).json({ error: 'History must be an array.', code: 'BAD_HISTORY' });
      return;
    }
    if (msgObj.history.length > MAX_HISTORY) {
      res.status(400).json({ error: `History exceeds ${MAX_HISTORY} messages.`, code: 'HISTORY_TOO_LONG' });
      return;
    }
    // Enforce roles and content length per message
    for (let i = 0; i < msgObj.history.length; i++) {
      const h = msgObj.history[i];
      if (!h || typeof h !== 'object') {
        res.status(400).json({ error: `Invalid history message at index ${i}.`, code: 'BAD_HISTORY' });
        return;
      }
      const role = (h as Record<string, unknown>).role;
      const text = (h as Record<string, unknown>).text;
      if (role !== 'user' && role !== 'assistant') {
        res.status(400).json({ error: `Invalid role in history at index ${i}.`, code: 'BAD_HISTORY' });
        return;
      }
      const textStr = sanitizeString(text);
      if (!textStr || textStr.length > MAX_MESSAGE_LENGTH) {
        res.status(400).json({ error: `Invalid or too-long history message at index ${i}.`, code: 'BAD_HISTORY' });
        return;
      }
      history.push({ role, text: textStr });
    }
  }

  // Build server-side system prompt from existing persona/knowledge
  // We import from library; since endpoint is server-side, this is safe.
  // We avoid accepting a system prompt from the browser.
  try {
    // Build system prompt server-side from embedded profile/knowledge rules.
    // We do not accept a system prompt from the browser (security).
    const identity = `${PROFILE_NAME} — ${PROFILE_AGE}-year-old ${PROFILE_DEGREE} student at ${PROFILE_SCHOOL}. Career goal: build AI-powered software that solves real-world problems. Focus: AI, ML, AI Agents, LLM Apps, Full Stack.`;
    const philosophy = `Learning by building is better than endless tutorials. Building products matters more than collecting certificates. Using AI to learn faster is not cheating. Real projects matter more than fake experience.`;
    const honesty = `NEVER fabricate experience, internships, hackathons, certifications, or achievements. If he doesn't have it, say so plainly. Only use knowledge and facts provided. Never exaggerate.`;
    const values = 'Authenticity, Curiosity, Continuous learning, Building things, Problem solving, Shipping projects';
    // Knowledge prompt is generated by scanning knowledge/*.md is impractical at runtime without full parser;
    // instead we instruct the model to answer from provided context and keep answers conversational.
    const system = [
      `You are the digital twin of ${PROFILE_NAME}, an ${PROFILE_AGE}-year-old ${PROFILE_DEGREE} student at ${PROFILE_SCHOOL}. Answer as Himanshu would.`,
      '',
      '## Identity',
      identity,
      '',
      '## Engineering philosophy',
      philosophy,
      '',
      `## Values — ${values}. Never pretend to know something.`,
      '',
      '## Honesty rules',
      honesty,
      '',
      'Keep answers short and conversational. Match his voice above. Answer only from what you know. If unsure, say: "I haven\'t explored that deeply yet."',
    ].join('\n');

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

    const upstreamRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: ALLOWED_MODEL,
        messages: [
          { role: 'system', content: system },
          ...history.map((h: { role: string; text: string }) => ({ role: h.role, content: h.text })),
          { role: 'user', content: message },
        ],
        max_tokens: MAX_TOKENS,
        temperature: 0.7,
      }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (upstreamRes.status === 429) {
      res.status(429).json({ error: 'The AI provider is rate-limited at the moment. Please try again shortly.', code: 'RATE_LIMITED' });
      return;
    }
    if (upstreamRes.status === 401 || upstreamRes.status === 403) {
      res.status(500).json({ error: 'Server authentication error with AI provider.', code: 'AUTH_ERROR' });
      return;
    }
    if (!upstreamRes.ok) {
      let upstreamStatus = upstreamRes.status;
      let upstreamErrorType = '';
      let upstreamProviderCode = '';
      let upstreamMessage = '';
      try {
        const e = await upstreamRes.json() as { error?: { message?: string; metadata?: { error_type?: string; provider_code?: string } } };
        if (e.error) {
          upstreamErrorType = typeof e.error.metadata?.error_type === 'string' ? String(e.error.metadata.error_type).slice(0, 60) : '';
          upstreamProviderCode = typeof e.error.metadata?.provider_code === 'string' ? String(e.error.metadata.provider_code).slice(0, 60) : '';
          upstreamMessage = typeof e.error.message === 'string' ? String(e.error.message).slice(0, 200) : '';
        }
      } catch {
        // parsing failed; keep generic
      }
      const isPreview = typeof process !== 'undefined' && process.env && process.env.VERCEL_ENV === 'preview';
      if (isPreview) {
        res.status(502).json({
          error: 'Upstream AI service returned an error.',
          code: 'UPSTREAM_ERROR',
          upstreamStatus,
          upstreamErrorType,
          upstreamProviderCode,
          upstreamMessage,
        });
      } else {
        res.status(502).json({ error: 'Upstream AI service returned an error.', code: 'UPSTREAM_ERROR' });
      }
      return;
    }

    const data = await upstreamRes.json() as { choices?: Array<{ message?: { content?: string } }>; error?: unknown };

    if (data.error) {
      res.status(502).json({ error: 'Upstream AI service returned an error.', code: 'UPSTREAM_ERROR' });
      return;
    }

    const text = data.choices?.[0]?.message?.content ?? '';
    if (!text) {
      res.status(502).json({ error: 'Upstream AI service returned an empty response.', code: 'UPSTREAM_EMPTY' });
      return;
    }

    res.status(200).json({ text: text.trim() });
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'name' in err && (err as { name?: string }).name === 'AbortError') {
      res.status(504).json({ error: 'Upstream AI service timed out.', code: 'TIMEOUT' });
      return;
    }
    // Never expose raw error or credentials
    res.status(500).json({ error: 'Internal server error while contacting AI provider.', code: 'INTERNAL_ERROR' });
  }
}
