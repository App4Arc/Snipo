// Vercel's own address for this site shows nothing, so that Snipo has one address.
export default function middleware(req) {
  if (new URL(req.url).hostname === 'snipo-app4arc.vercel.app') return new Response('There is nothing at this address.', { status: 404 });
}
