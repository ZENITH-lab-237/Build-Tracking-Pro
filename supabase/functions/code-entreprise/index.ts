/**
 * Fonction serveur "code-entreprise" (Supabase Edge Function, Deno) — version 0.20 (CORS : production limitée à l'adresse de l'application).
 *
 * Écran « code entreprise » : le code saisi existe-t-il ? Renvoie seulement le code, le sigle et
 * le type (jamais la raison sociale ni les comptes).
 *
 * Deux protections contre les programmes qui essaient des milliers de codes :
 *   1. Anti-robot Cloudflare Turnstile : le téléphone envoie un jeton prouvant qu'une vraie personne
 *      utilise l'application ; la fonction le fait vérifier par Cloudflare. Secret de la fonction :
 *      TURNSTILE_SECRET (clé secrète du widget « Build Tracking Pro » dans Cloudflare → Turnstile).
 *      Sans ce secret, la vérification est sautée (serveur de démonstration) : seule la limite 2 joue.
 *   2. 20 essais par adresse IP toutes les 10 minutes (règle du serveur, fonction SQL).
 *
 * Appelable sans être connecté (verify_jwt = false), seulement depuis les adresses de l'application.
 * La fonction SQL n'est plus appelable directement par le téléphone (migration 0008).
 */
import { createClient } from 'npm:@supabase/supabase-js@2.121.0';

const ORIGINES = (Deno.env.get('ORIGINES_AUTORISEES') ||
  // Audit 0.20 (CORS) : en PRODUCTION, seule l'adresse publique de l'application est acceptée ;
  // les adresses de test (localhost...) ne sont permises que sur le serveur de DÉMONSTRATION.
  ((Deno.env.get('SUPABASE_URL') || '').includes('jpuzsctvpphqaghncjvc')
    ? 'https://build-tracking-pro.pages.dev,https://zenith-lab-237.github.io,http://localhost:8080,http://127.0.0.1:8080,https://btp.test'
    : 'https://build-tracking-pro.pages.dev,https://zenith-lab-237.github.io')).split(',').map((o) => o.trim());

Deno.serve(async (req) => {
  const origine = req.headers.get('origin') || '';
  const CORS = {
    'Access-Control-Allow-Origin': ORIGINES.includes(origine) ? origine : ORIGINES[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
  const reponse = (corps: unknown, statut = 200) =>
    new Response(JSON.stringify(corps), { status: statut, headers: { ...CORS, 'Content-Type': 'application/json' } });

  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return reponse({ erreur: 'Méthode non autorisée' }, 405);
  if (origine && !ORIGINES.includes(origine)) return reponse({ erreur: 'Origine non autorisée' }, 403);

  let corps: Record<string, unknown> = {};
  try { corps = await req.json(); } catch { /* corps vide */ }
  const code = typeof corps.code === 'string' ? corps.code.trim().toUpperCase() : '';
  if (!/^[A-Z0-9-]{3,20}$/.test(code)) return reponse({ entreprise: null });

  // Adresse du téléphone (pour la limite d'essais et pour Cloudflare)
  const ip = (req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for') || 'inconnue').split(',')[0].trim();

  // 1. Anti-robot (si le secret est configuré sur ce serveur)
  const secret = Deno.env.get('TURNSTILE_SECRET');
  if (secret) {
    const jeton = typeof corps.jeton === 'string' ? corps.jeton : '';
    let valide = false;
    if (jeton && jeton.length < 4096) {
      try {
        const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
          method: 'POST',
          body: new URLSearchParams({ secret, response: jeton, remoteip: ip }),
        });
        valide = Boolean((await r.json()).success);
      } catch { valide = false; }
    }
    if (!valide) return reponse({ erreur: 'Vérification anti-robot échouée. Rechargez la page et réessayez.' }, 403);
  }

  // 2. Recherche du code, avec la limite d'essais par adresse IP
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data, error } = await admin.rpc('entreprise_existe_verifiee', { p_code: code, p_ip: ip });
  if (error?.code === 'P0001') return reponse({ erreur: error.message }, 429);
  if (error) return reponse({ erreur: 'Serveur indisponible, réessayez.' }, 500);
  return reponse({ entreprise: data?.[0] || null });
});
