import api from '../server/api.mjs';
const svar = (req) => {
  const u = new URL(req.url), sti = u.searchParams.get('_sti');
  if (sti !== null) { u.pathname = `/api/${sti}`; u.searchParams.delete('_sti'); u.searchParams.delete('sti'); }
  return api(req, { url: u, ip: req.headers.get('x-real-ip') || '' });
};
export const GET = svar, POST = svar;
