import { getSupabaseClient } from "../lib/supabase";

export type AuditLogEntry = {
  audit_id: string;
  created_at: string;
  actor_name: string;
  actor_role: string;
  action: string;
  entity_type: string;
  outcome: string;
  total_count: number;
};

export async function listAuditLogs(input: {
  search?: string;
  fromDate?: string;
  throughDate?: string;
  limit?: number;
  offset?: number;
} = {}): Promise<AuditLogEntry[]> {
  const { data, error } = await getSupabaseClient().rpc("list_audit_log_workspace", {
    p_search: input.search?.trim() || null,
    p_from_date: input.fromDate || null,
    p_through_date: input.throughDate || null,
    p_limit: input.limit ?? 50,
    p_offset: input.offset ?? 0,
  });
  if (error) throw error;
  return (data ?? []) as AuditLogEntry[];
}
