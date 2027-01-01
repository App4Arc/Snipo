// Gives a signed-in person a one-time code that signs in their own desktop app.
// The website calls it after "Allow" (site/connect.js) and hands the code to the app on
// the same computer, encrypted. Who is asking comes from the login server, never from the request.
const SERVER = Deno.env.get('SUPABASE_URL');
const SECRET = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const ORIGINS = ['https://snipo.app4arc.com'];

Deno.serve(async (req) => {
  const origin = req.headers.get('origin') ?? '';
  const headers = {
    'Content-Type': 'application/json', 'Cache-Control': 'no-store', Vary: 'Origin',
    ...(ORIGINS.includes(origin) && { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'POST' }),
  };
  const answer = (status, body) => new Response(JSON.stringify(body), { status, headers });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST') return answer(405, { message: 'Not allowed.' });
  const authorization = req.headers.get('authorization') ?? '';
  if (!/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(authorization)) return answer(401, { message: 'Sign in first.' });
  const who = await fetch(`${SERVER}/auth/v1/user`, { headers: { apikey: SECRET, Authorization: authorization } });
  const user = who.ok ? await who.json() : null;
  if (!user?.id || !user.email || user.is_anonymous) return answer(401, { message: 'Sign in first.' });
  const made = await fetch(`${SERVER}/auth/v1/admin/generate_link`, {
    method: 'POST', headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'magiclink', email: user.email }),
  });
  const code = made.ok ? (await made.json()).hashed_token : null;
  return code ? answer(200, { code }) : answer(502, { message: 'Try again.' });
});
