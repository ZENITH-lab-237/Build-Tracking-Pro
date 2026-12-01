-- =====================================================================
-- 0008 — Anti-robot (Cloudflare Turnstile) sur l'écran « code entreprise » (version 0.10)
--
-- Le téléphone ne peut plus interroger directement « entreprise_existe » : il passe par la
-- fonction serveur « code-entreprise », qui vérifie d'abord le jeton anti-robot auprès de
-- Cloudflare, puis appelle la fonction ci-dessous avec l'adresse IP du téléphone.
-- La limite reste : 20 essais par adresse IP toutes les 10 minutes.
-- =====================================================================

create or replace function public.entreprise_existe_verifiee(p_code text, p_ip text)
returns table(code text, sigle text, type text) language plpgsql security definer set search_path = '' as $$
declare
  adresse text := coalesce(nullif(left(p_ip, 64), ''), 'inconnue');
begin
  delete from private.essais_code where date < now() - interval '1 hour';
  if (select count(*) from private.essais_code e where e.ip = adresse and e.date > now() - interval '10 minutes') >= 20 then
    raise exception 'Trop d''essais. Réessayez dans quelques minutes.' using errcode = 'P0001';
  end if;
  insert into private.essais_code (ip) values (adresse);
  return query select e.code, e.sigle, e.type from public.entreprises e where e.code = upper(p_code) and e.actif;
end $$;

-- Réservée à la fonction serveur (clé secrète) : ni le public, ni les téléphones
revoke execute on function public.entreprise_existe_verifiee(text, text) from public, anon, authenticated;
grant execute on function public.entreprise_existe_verifiee(text, text) to service_role;

-- L'ancienne porte d'entrée directe est fermée (elle contournerait l'anti-robot)
revoke execute on function public.entreprise_existe(text) from public, anon, authenticated;
