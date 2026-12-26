/**
 * Fonction serveur "serveurs-appel" (Supabase Edge Function, Deno) — version 0.20.
 *
 * Donne à l'application la liste des serveurs qui aident deux téléphones à se joindre pour un appel :
 *   - STUN : découvre l'adresse publique du téléphone (suffit quand les réseaux sont simples) ;
 *   - TURN : RELAIS de l'audio quand la connexion directe est impossible. L'audio reste chiffré
 *     de bout en bout : le relais ne peut pas l'écouter.
 *
 * Les clés du relais sont des SECRETS de la fonction (jamais dans l'application) :
 *   Option 1 : Cloudflare Realtime TURN : CLOUDFLARE_TURN_KEY_ID, CLOUDFLARE_TURN_API_TOKEN
 *   Option 2 : tout autre relais TURN : TURN_URLS, TURN_USERNAME, TURN_CREDENTIAL
 * Sans secret : STUN seulement.
 *
 * Réservée aux personnes connectées (verify_jwt), et seulement PENDANT un appel où elles sont
 * appelant ou appelé (audit A16). v0.20 : CORS limité aux adresses de l'application.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.121.0';

// Audit 0.20 (CORS) : plus de « * » : seulement l'adresse de l'application (et, sur le serveur de
// DÉMONSTRATION, les adresses de test).
const ORIGINES = (Deno.env.get('ORIGINES_AUTORISEES') ||
  ((Deno.env.get('SUPABASE_URL') || '').includes('jpuzsctvpphqaghncjvc')
    ? 'https://build-tracking-pro.pages.dev,https://zenith-lab-237.github.io,http://localhost:8080,http://127.0.0.1:8080,https://btp.test'
    : 'https://build-tracking-pro.pages.dev,https://zenith-lab-237.github.io')).split(',').map((o) => o.trim());
const STUN = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];

Deno.serve(async (req) => {
  const origine = req.headers.get('origin') || '';
  const CORS = {
    'Access-Control-Allow-Origin': ORIGINES.includes(origine) ? origine : ORIGINES[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    Vary: 'Origin',
  };
  const reponse = (corps: unknown) => new Response(JSON.stringify(corps), { headers: { ...CORS, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (origine && !ORIGINES.includes(origine)) return new Response(JSON.stringify({ erreur: 'Origine non autorisée' }), { status: 403, headers: { ...CORS, 'Content-Type': 'application/json' } });
  const serveurs: unknown[] = [...STUN];

  let corps: Record<string, unknown> = {};
  try { corps = await req.json(); } catch { /* corps vide */ }
  const jeton = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: { user } } = await admin.auth.getUser(jeton);
  const appelId = typeof corps.appel === 'string' && /^[0-9a-f-]{36}$/.test(corps.appel) ? corps.appel : '';
  const { data: appel } = user && appelId
    ? await admin.from('appels').select('id').eq('id', appelId).in('statut', ['sonne', 'en_cours']).or(`appelant.eq.${user.id},appele.eq.${user.id}`).maybeSingle()
    : { data: null };
  if (!appel) return reponse({ iceServers: serveurs, relais: 'refuse' });
  let relais = 'aucun';

  const cleCf = Deno.env.get('CLOUDFLARE_TURN_KEY_ID');
  const jetonCf = Deno.env.get('CLOUDFLARE_TURN_API_TOKEN');
  if (cleCf && jetonCf) {
    try {
      const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${cleCf}/credentials/generate-ice-servers`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${jetonCf}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ttl: 7200 }),
      });
      if (r.ok) {
        const d = await r.json();
        const liste = Array.isArray(d.iceServers) ? d.iceServers : d.iceServers ? [d.iceServers] : [];
        for (const s of liste) {
          const urls = (Array.isArray(s.urls) ? s.urls : [s.urls]).filter((u: string) => !/:53(\?|$)/.test(u));
          if (urls.length) serveurs.push({ ...s, urls });
        }
        relais = 'cloudflare';
      }
    } catch { /* relais indisponible : STUN seulement */ }
  }

  const urls = Deno.env.get('TURN_URLS');
  if (urls && Deno.env.get('TURN_USERNAME') && Deno.env.get('TURN_CREDENTIAL')) {
    serveurs.push({ urls: urls.split(',').map((u) => u.trim()), username: Deno.env.get('TURN_USERNAME'), credential: Deno.env.get('TURN_CREDENTIAL') });
    if (relais === 'aucun') relais = 'turn';
  }

  return reponse({ iceServers: serveurs, relais });
});
