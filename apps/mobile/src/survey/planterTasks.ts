import type { ConsentListPhase } from './consentPolicy';

export type TaskState = 'done' | 'in_progress' | 'todo' | 'declined';

export type PlanterTask =
  | { kind: 'consent'; key: string; title: string; state: TaskState }
  | { kind: 'household'; key: string; title: string; state: TaskState }
  | { kind: 'survey'; key: string; title: string; state: TaskState; surveyIndex: number }
  | { kind: 'parcel'; key: string; title: string; state: TaskState; parcelId: string };

export type PlanterTaskInput = {
  /** Consent resume step of the planter; null when it could not be read. */
  consentStep: string | null;
  hasHouseholdLocation: boolean;
  /** Surveys already in display order, with their consent-aware phase. */
  surveys: Array<{ title: string; phase: ConsentListPhase }>;
  parcels: Array<{ id: string; label: string; mappingStatus: string | null }>;
};

const MAPPED = new Set(['point_only', 'contour_complete', 'pending_validation', 'validated']);

function surveyState(phase: ConsentListPhase): TaskState {
  if (phase === 'declined') return 'declined';
  if (phase === 'done') return 'done';
  if (phase === 'in_progress' || phase === 'consent_pending') return 'in_progress';
  return 'todo';
}

/**
 * Everything an agent has to do for one planter, in field order, each with its state, so the
 * planter page shows what is already done (ticked) and opens each task in one tap.
 */
export function planterTasks(input: PlanterTaskInput): { tasks: PlanterTask[]; done: number; total: number } {
  const tasks: PlanterTask[] = [];
  if (input.consentStep) {
    tasks.push({
      kind: 'consent',
      key: 'consent',
      title: 'Consentement',
      state: input.consentStep === 'ready' ? 'done' : input.consentStep === 'declined' ? 'declined' : 'todo',
    });
  }
  tasks.push({
    kind: 'household',
    key: 'household',
    title: 'Emplacement du ménage',
    state: input.hasHouseholdLocation ? 'done' : 'todo',
  });
  input.surveys.forEach((survey, surveyIndex) =>
    tasks.push({ kind: 'survey', key: `survey-${surveyIndex}`, title: survey.title, state: surveyState(survey.phase), surveyIndex })
  );
  for (const parcel of input.parcels) {
    tasks.push({
      kind: 'parcel',
      key: `parcel-${parcel.id}`,
      title: `Cartographie ${parcel.label}`,
      state: MAPPED.has(parcel.mappingStatus ?? '') ? 'done' : parcel.mappingStatus === 'contour_draft' ? 'in_progress' : 'todo',
      parcelId: parcel.id,
    });
  }
  // A declined task is settled: it counts as neither done nor left to do.
  const counted = tasks.filter((task) => task.state !== 'declined');
  return { tasks, done: counted.filter((task) => task.state === 'done').length, total: counted.length };
}
