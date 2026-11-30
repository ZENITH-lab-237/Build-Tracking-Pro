-- =====================================================================
-- Build Tracking Pro — migration 0004 (version 0.7.1) : fiabilité des appels vocaux
-- (Déjà appliquée sur le projet Supabase ; ce fichier sert de référence.)
-- Va avec la fonction serveur "serveurs-appel" (relais TURN, voir supabase/README.md).
-- =====================================================================

-- Diagnostic technique de chaque appel (chemins réseau, état de connexion, son reçu),
-- envoyé par chacun des deux téléphones à la fin de l'appel.
alter table public.appels add column if not exists diagnostic jsonb not null default '{}'::jsonb;

create or replace function public.noter_diagnostic_appel(p_appel uuid, p_infos jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare moi uuid := (select auth.uid());
begin
  update public.appels
     set diagnostic = diagnostic || jsonb_build_object(case when moi = appelant then 'appelant' else 'appele' end, p_infos)
   where id = p_appel and moi in (appelant, appele) and pg_column_size(p_infos) < 8000;
end $$;
revoke execute on function public.noter_diagnostic_appel(uuid, jsonb) from public, anon;
grant execute on function public.noter_diagnostic_appel(uuid, jsonb) to authenticated;

-- Un appel resté ouvert (téléphone éteint en plein appel) ne bloque plus la personne :
-- sonnerie de plus d'une minute = manqué ; « en cours » depuis plus de 3 heures = terminé.
create or replace function public.lancer_appel(p_conversation text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.conversations; moi uuid := (select auth.uid()); autre uuid; nouvel uuid;
begin
  select * into c from public.conversations where id = p_conversation;
  if c is null or c.type <> 'directe' or not private.peut_envoyer(p_conversation) then
    raise exception 'Appel non autorisé par les règles de communication' using errcode = '42501';
  end if;
  select p into autre from unnest(c.participants) p where p <> moi limit 1;
  update public.appels set statut = 'manque', fin = now() where statut = 'sonne' and cree_le < now() - interval '1 minute';
  update public.appels set statut = 'termine', fin = now() where statut = 'en_cours' and debut < now() - interval '3 hours';
  if exists (select 1 from public.appels where statut in ('sonne', 'en_cours') and (appelant = autre or appele = autre)) then
    raise exception 'Votre correspondant est déjà en ligne' using errcode = 'P0001';
  end if;
  insert into public.appels (entreprise_code, conversation_id, appelant, appele)
  values (c.entreprise_code, c.id, moi, autre) returning id into nouvel;
  return nouvel;
end $$;
