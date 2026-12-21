-- 0005_payslip_details.sql
-- Hours and days printed on the payslip (PayslipDetails), for the check against the published schedule. Same RLS as the table.
alter table public.payslips add column details jsonb;
