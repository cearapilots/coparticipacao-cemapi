-- =========================================================================
-- Endurecimento de segurança (17/12/2026)
--
-- Antes: qualquer conta criada pelo cadastro público ganhava o papel
-- 'leitura' automaticamente, e 12 tabelas liberavam SELECT para qualquer
-- usuário logado (USING (true)), mesmo sem papel.
--
-- Depois:
--   1) Contas novas nascem SEM papel; o admin atribui o papel depois.
--      (O primeiro usuário do sistema continua virando admin.)
--   2) Ler as tabelas de negócio exige papel admin, rh ou leitura.
--   3) Gravar no audit_log também exige papel.
--
-- Nada muda para quem já tem papel (admin, rh, leitura).
-- Idempotente: pode ser executada mais de uma vez sem erro.
-- Como aplicar: Supabase -> SQL Editor -> colar este arquivo -> Run.
-- =========================================================================

BEGIN;

-- 1) Novos usuários sem papel ----------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  is_first boolean;
BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (NEW.id, NEW.email, COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.email))
  ON CONFLICT (id) DO NOTHING;

  SELECT NOT EXISTS (SELECT 1 FROM public.user_roles) INTO is_first;
  IF is_first THEN
    INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'admin');
  END IF;
  -- Os demais ficam sem papel até o admin atribuir um.
  RETURN NEW;
END;
$$;

-- 2) Leitura das tabelas de negócio exige papel ----------------------------
DO $$
DECLARE
  t text;
  p record;
  tabelas text[] := ARRAY[
    'employees', 'employee_aliases', 'monthly_usage', 'installment_plans',
    'installment_plan_items', 'payroll_monthly_ledger', 'payroll_exports',
    'payroll_export_items', 'import_batches', 'import_items', 'app_settings',
    'employee_monthly_cap_overrides'
  ];
BEGIN
  FOREACH t IN ARRAY tabelas LOOP
    -- Remove qualquer política de leitura aberta (USING (true)), seja qual
    -- for o nome (no repositório elas se chamam *_read_all_auth).
    FOR p IN
      SELECT policyname FROM pg_policies
      WHERE schemaname = 'public' AND tablename = t
        AND cmd = 'SELECT' AND qual = 'true'
    LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, t);
    END LOOP;

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_read_with_role', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated '
      'USING ((SELECT public.has_any_role((SELECT auth.uid()), '
      'ARRAY[''admin'', ''rh'', ''leitura'']::public.app_role[])))',
      t || '_read_with_role', t
    );
  END LOOP;
END $$;

-- 3) audit_log: gravar exige papel -----------------------------------------
DROP POLICY IF EXISTS "audit_insert_auth" ON public.audit_log;
CREATE POLICY "audit_insert_auth" ON public.audit_log FOR INSERT TO authenticated
  WITH CHECK (
    actor_user_id = auth.uid()
    AND public.has_any_role(auth.uid(), ARRAY['admin', 'rh', 'leitura']::public.app_role[])
  );

COMMIT;

-- Conferência: não deve sobrar nenhuma leitura aberta (USING (true)) nas
-- tabelas do sistema. O resultado esperado é 0 linhas.
SELECT tablename, policyname, cmd, roles, qual
FROM pg_policies
WHERE schemaname = 'public' AND qual = 'true'
ORDER BY tablename, policyname;
