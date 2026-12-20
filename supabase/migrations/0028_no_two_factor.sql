-- Two-step sign-in (authenticator app) is no longer required for staff: a password sign-in is enough.
-- Every access rule that called mfa_ok() keeps working; it now always passes.
create or replace function public.mfa_ok() returns boolean language sql stable as $$ select true $$;
-- Remove enrolled authenticators so sign-in and password changes never ask for a code.
delete from auth.mfa_factors;
