-- Fix: Grant permissions to anon and authenticated roles for contract_documents
-- Run in: https://supabase.com/dashboard/project/tcldbeieywjpuaipalpq/sql

GRANT SELECT, INSERT, UPDATE, DELETE ON contract_documents TO anon, authenticated;

-- Also ensure RLS policy is correct (drop and recreate if needed)
DROP POLICY IF EXISTS "allow_all_contract_documents" ON contract_documents;
CREATE POLICY "allow_all_contract_documents"
  ON contract_documents
  FOR ALL
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);

-- Verify: check grant was applied
SELECT grantee, privilege_type
FROM information_schema.role_table_grants
WHERE table_name = 'contract_documents';

-- Server-only privileges required by the supplier invitation endpoint.
-- The Supabase secret/service_role key bypasses RLS, but still needs SQL grants.
GRANT USAGE ON SCHEMA public TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.users TO service_role;
GRANT SELECT ON TABLE public.roles TO service_role;
GRANT SELECT, UPDATE ON TABLE public.suppliers TO service_role;

-- Verify the invite endpoint's table privileges.
SELECT table_name, grantee, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND grantee = 'service_role'
  AND table_name IN ('users', 'suppliers')
ORDER BY table_name, privilege_type;
