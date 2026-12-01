import { isRealSupabaseClient } from '@appsurvey/shared';
import { isSupabaseConfigured } from '../services/supabaseConfig';
import { supabaseClient } from '../services/authService';
import { parseMappingQualityReport, type MappingQualityReport } from '../mapping/qualityReport';

export type { MappingQualityReport };

/**
 * Server-side geography checks (PostGIS, migration 015): invalid shapes, overlaps between the
 * latest plot contours, measured vs declared area. Needs the network.
 */
export async function loadMappingQualityReport(): Promise<MappingQualityReport> {
  if (!isSupabaseConfigured() || !isRealSupabaseClient(supabaseClient)) {
    throw new Error('Serveur non configuré.');
  }
  const { data, error } = await (supabaseClient as unknown as {
    rpc: (fn: string) => Promise<{ data: unknown; error: { message: string; code?: string } | null }>;
  }).rpc('mapping_quality_report');
  if (error) {
    if (error.code === 'PGRST202' || /mapping_quality_report/.test(error.message) && /not find|does not exist/i.test(error.message)) {
      throw new Error('Les contrôles ne sont pas encore installés sur le serveur (migration 015).');
    }
    if (error.code === '42501') throw new Error('Réservé à l’administrateur et aux responsables de site.');
    throw new Error(error.message);
  }
  return parseMappingQualityReport(data);
}
