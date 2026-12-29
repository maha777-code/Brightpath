/** Vercel function: the visitor's country from Vercel's edge geolocation, used to pick a pricing currency. */
export function GET(request: Request): Response {
  const country = request.headers.get('x-vercel-ip-country')?.trim().toUpperCase() || null;
  return Response.json({ country }, { headers: { 'Cache-Control': 'private, no-store' } });
}
