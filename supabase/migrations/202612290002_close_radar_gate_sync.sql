-- Applied to production 2026-12-28 (Karen finding 5, Olivier: "1 and 2").
-- radar_gate_sync() is run by its timer as postgres. Nobody else needs it.
revoke execute on function public.radar_gate_sync() from public, anon, authenticated;
