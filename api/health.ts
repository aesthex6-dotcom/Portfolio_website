// Isolated diagnostic route — no imports, no env, no network.
// Same Vercel serverless convention as api/chat.ts.
export default async function handler(req: { method?: string }, res: { status: (n: number) => { json: (o: unknown) => unknown; end: () => unknown }; json: (o: unknown) => unknown }) {
  if (req.method === 'GET') {
    res.status(200).json({ ok: true, route: 'health' });
    return;
  }
  res.status(405).json({ error: 'Method not allowed', code: 'METHOD_NOT_ALLOWED' });
}
