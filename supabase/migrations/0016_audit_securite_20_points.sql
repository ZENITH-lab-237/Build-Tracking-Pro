-- =====================================================================================
-- 0016 — Audit de sécurité « 20 points » (décembre 2026)
--
-- 1. Inscriptions libres BLOQUÉES par la base elle-même : un compte ne peut être créé que par la
--    fonction serveur « gerer-comptes » (qui le marque app_metadata.cree_par = 'btp') ou par un
--    administrateur en SQL. Une inscription envoyée directement à l'API d'authentification
--    (/auth/v1/signup) est refusée, même si l'option « Allow new users to sign up » est restée
--    activée dans le tableau de bord Supabase. (app_metadata n'est PAS modifiable par la personne
--    qui s'inscrit : seul le serveur peut y écrire.)
-- 2. Sessions qui EXPIRENT, réglées par le serveur (l'offre gratuite de Supabase ne le fait pas) :
--    toutes les 15 minutes, on supprime les sessions ouvertes depuis plus de 7 jours ou inutilisées
--    depuis plus de 72 heures. Leurs jetons de renouvellement meurent avec elles : le téléphone
--    doit se reconnecter avec le mot de passe (le jeton d'accès en cours expire en 1 heure au plus).
-- 3. search_path figé sur private.seuil_validation (alerte du conseiller de sécurité Supabase).
-- =====================================================================================

-- ---------- 1. Pas d'inscription libre ----------
-- Contrôle DIFFÉRÉ (à la fin de l'opération) : le service d'authentification crée d'abord le compte, puis
-- écrit app_metadata dans la même opération ; c'est donc à la fin qu'on vérifie la marque cree_par = 'btp'.
-- session_user (et non current_user : dans une fonction « security definer », current_user est le
-- propriétaire de la fonction) = « supabase_auth_admin » : le compte vient du service d'authentification
-- (inscription libre OU fonction gerer-comptes). Un administrateur qui crée un compte en SQL n'est pas concerné.
-- Vérifié sur le serveur de démonstration : sans la marque → refusé ; avec la marque → accepté.
create or replace function private.refuser_inscription_libre()
returns trigger language plpgsql security definer set search_path = '' as $$
declare app jsonb;
begin
  if session_user <> 'supabase_auth_admin' then return null; end if;
  select u.raw_app_meta_data into app from auth.users u where u.id = new.id;
  if not found then return null; end if;   -- compte déjà retiré dans la même opération
  if coalesce(app->>'cree_par', '') <> 'btp' then
    raise exception 'Inscription libre interdite : les comptes sont créés par la direction de l''entreprise.'
      using errcode = '42501';
  end if;
  return null;
end $$;

drop trigger if exists refuser_inscription_libre on auth.users;
create constraint trigger refuser_inscription_libre after insert on auth.users
  deferrable initially deferred
  for each row execute function private.refuser_inscription_libre();

-- ---------- 2. Expiration des sessions ----------
create or replace function private.expirer_sessions()
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  delete from auth.sessions
   where created_at < now() - interval '7 days'
      or coalesce(refreshed_at, updated_at, created_at) < now() - interval '72 hours';
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function private.expirer_sessions() from public, anon, authenticated;

create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname = 'btp-expirer-sessions';
select cron.schedule('btp-expirer-sessions', '*/15 * * * *', $$select private.expirer_sessions()$$);
-- Historique des exécutions de pg_cron : on ne garde que 7 jours
select cron.unschedule(jobid) from cron.job where jobname = 'btp-nettoyer-historique-cron';
select cron.schedule('btp-nettoyer-historique-cron', '17 3 * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$);

-- ---------- 3. search_path figé ----------
alter function private.seuil_validation(text) set search_path = '';
