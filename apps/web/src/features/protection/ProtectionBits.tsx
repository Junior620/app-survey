import { AlertTriangle } from 'lucide-react';
import {
  ageRangeLabel,
  PARTICIPATION_LABELS,
  PRIORITY_LABELS,
  RULE_TITLES,
  SOURCE_LABELS,
  STATUS_LABELS,
  type CaseStatus,
  type Priority,
  type Reason,
} from '../../domain/protection';
import { formatDate } from '../../lib/format';

const PRIORITY_CLASS: Record<Priority, string> = { IMMEDIATE: 'danger', ELEVEE: 'wait', SOUTIEN_SCOLAIRE: 'info', AUCUNE: '' };

/** Priority as a word, never as a colour alone. */
export function PriorityChip({ priority }: { priority: Priority }) {
  return (
    <span className={`chip ${PRIORITY_CLASS[priority]}`}>
      {priority === 'IMMEDIATE' && <AlertTriangle className="icon" aria-hidden="true" style={{ width: 14, height: 14 }} />}
      {PRIORITY_LABELS[priority]}
    </span>
  );
}

const STATUS_CLASS: Record<CaseStatus, string> = { A_QUALIFIER: 'wait', EN_VERIFICATION: 'wait', CONFIRME: 'danger', EN_REMEDIATION: 'info', EN_SUIVI: 'info', RESOLU: 'ok', NON_CONFIRME: '', CLOS: '' };
export const StatusChip = ({ status }: { status: CaseStatus }) => <span className={`chip ${STATUS_CLASS[status]}`}>{STATUS_LABELS[status]}</span>;

const period = (p: Reason['periode']) => {
  if (!p) return 'les 12 derniers mois';
  return p.debut === p.fin ? `le ${formatDate(p.debut)}` : `du ${formatDate(p.debut)} au ${formatDate(p.fin)}`;
};

/** One reason of « Pourquoi ce signal ? »: the fact, who reported it, when, at what age, which rule. */
export function ReasonCard({ reason }: { reason: Reason }) {
  return (
    <li className="reason">
      <div className="reason-head">
        <b>
          {reason.regle} · {RULE_TITLES[reason.regle] ?? reason.regle}
        </b>
        <PriorityChip priority={reason.urgence} />
        {reason.statut === 'INCERTAIN' && <span className="chip">À confirmer</span>}
      </div>
      <p className="reason-fact">{reason.fait}</p>
      <dl className="reason-facts">
        <div>
          <dt>Source</dt>
          <dd>{SOURCE_LABELS[reason.source] ?? reason.source}</dd>
        </div>
        <div>
          <dt>Participation</dt>
          <dd>{reason.participation ? (PARTICIPATION_LABELS[reason.participation] ?? reason.participation) : '—'}</dd>
        </div>
        <div>
          <dt>Période</dt>
          <dd>{period(reason.periode)}</dd>
        </div>
        <div>
          <dt>Âge au moment des faits</dt>
          <dd>{reason.ageAuxFaits ? ageRangeLabel(reason.ageAuxFaits) : 'non daté (voir l’âge à la visite)'}</dd>
        </div>
        <div>
          <dt>Question</dt>
          <dd className="mono">{reason.questionRef}</dd>
        </div>
      </dl>
    </li>
  );
}
