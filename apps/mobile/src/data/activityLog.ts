import { isRealSupabaseClient } from '@appsurvey/shared';
import { isSupabaseConfigured } from '../services/supabaseConfig';
import { supabaseClient } from '../services/authService';
import { parseActivityRow, type ActivityLine } from './activityLabels';

export type { ActivityLine };

type Query = {
  select: (cols: string) => Query;
  order: (col: string, opts: { ascending: boolean }) => Query;
  eq: (col: string, value: string) => Query;
  limit: (n: number) => Promise<{ data: unknown; error: { message: string; code?: string } | null }>;
};

/**
 * Admin only: the latest operations made by the agents (activity_log, migration 018).
 * The server returns nothing to other roles. Needs the network.
 */
export async function loadActivityLog(options: { accountId?: string | null; limit?: number } = {}): Promise<ActivityLine[]> {
  if (!isSupabaseConfigured() || !isRealSupabaseClient(supabaseClient)) {
    throw new Error('Serveur non configuré.');
  }
  const client = supabaseClient as unknown as { from: (table: string) => Query };
  let query = client
    .from('activity_log')
    .select('id, account_id, agent_name, entity_type, entity_id, operation, summary, occurred_at')
    .order('occurred_at', { ascending: false });
  if (options.accountId) query = query.eq('account_id', options.accountId);
  const { data, error } = await query.limit(options.limit ?? 300);
  if (error) {
    if (error.code === '42P01' || error.code === 'PGRST205' || /activity_log/.test(error.message)) {
      throw new Error('Le journal n’est pas encore installé sur le serveur (migration 018).');
    }
    throw new Error(error.message);
  }
  return Array.isArray(data) ? data.map((row) => parseActivityRow(row as Record<string, unknown>)) : [];
}
