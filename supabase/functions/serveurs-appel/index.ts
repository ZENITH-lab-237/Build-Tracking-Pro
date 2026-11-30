/**
 * Fonction serveur "serveurs-appel" (Supabase Edge Function, Deno) — version 0.7.1.
 *
 * Donne à l'application la liste des serveurs qui aident deux téléphones à se joindre pour un appel :
 *   - STUN : découvre l'adresse publique du téléphone (suffit quand les réseaux sont simples) ;
 *   - TURN : RELAIS de l'audio quand la connexion directe est impossible (Wi-Fi qui isole les
 *     appareils, réseau mobile partagé derrière une seule adresse...). L'audio reste chiffré
 *     de bout en bout : le relais ne peut pas l'écouter.
 *
 * Les clés du relais sont des SECRETS de la fonction (jamais dans l'application) :
 *   Option 1 (recommandée, gratuite jusqu'à 1 000 Go/mois) : Cloudflare Realtime TURN
 *     CLOUDFLARE_TURN_KEY_ID, CLOUDFLARE_TURN_API_TOKEN
 *     -> identifiants temporaires (valables 2 heures) générés à chaque appel.
 *   Option 2 : tout autre relais TURN (Metered, coturn hébergé...)
 *     TURN_URLS (séparées par des virgules), TURN_USERNAME, TURN_CREDENTIAL
 * Sans secret : STUN seulement (les appels marchent sur les réseaux simples uniquement).
 *
 * Réservée aux personnes connectées (jeton vérifié par Supabase : verify_jwt).
 */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
};
const STUN = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];

const reponse = (corps: unknown) => new Response(JSON.stringify(corps), { headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const serveurs: unknown[] = [...STUN];
  let relais = 'aucun';

  // Option 1 : Cloudflare (identifiants temporaires)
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
        // Selon la version de l'API : un tableau, ou un seul objet
        const liste = Array.isArray(d.iceServers) ? d.iceServers : d.iceServers ? [d.iceServers] : [];
        // Les adresses sur le port 53 sont souvent bloquées par les navigateurs : on les retire
        for (const s of liste) {
          const urls = (Array.isArray(s.urls) ? s.urls : [s.urls]).filter((u: string) => !/:53(\?|$)/.test(u));
          if (urls.length) serveurs.push({ ...s, urls });
        }
        relais = 'cloudflare';
      }
    } catch { /* relais indisponible : STUN seulement */ }
  }

  // Option 2 : relais TURN fixe
  const urls = Deno.env.get('TURN_URLS');
  if (urls && Deno.env.get('TURN_USERNAME') && Deno.env.get('TURN_CREDENTIAL')) {
    serveurs.push({ urls: urls.split(',').map((u) => u.trim()), username: Deno.env.get('TURN_USERNAME'), credential: Deno.env.get('TURN_CREDENTIAL') });
    if (relais === 'aucun') relais = 'turn';
  }

  return reponse({ iceServers: serveurs, relais });
});
