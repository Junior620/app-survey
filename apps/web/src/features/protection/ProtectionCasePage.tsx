import { useId, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAsync, usePortal } from '../../data/portal';
import {
  COMPLETENESS_LABELS,
  effectiveEvaluation,
  eventLabel,
  FOLLOWUP_LABELS,
  HOUSEHOLD_SIGNAL_LABELS,
  QUALIFY_CHOICES,
  reasonError,
  RESULT_LABELS,
  SEX_LABELS,
  STATUS_LABELS,
  unresolvedLabel,
  type CaseStatus,
  type EvaluationEntry,
  type FollowupKind,
  type ProtectionCaseDetail,
} from '../../domain/protection';
import { formatDate, formatDateTime } from '../../lib/format';
import { PriorityChip, ReasonCard } from './ProtectionBits';

/**
 * One child's case: « Pourquoi ce signal ? » (each reason with its fact, source, period, age at the
 * time, question and rule version), the unresolved checks, the human decision with its written
 * reason, who follows the case and until when, the follow-up visits, the history, and any
 * difference between the phone and the server replay. Opening this page is logged.
 */
export function ProtectionCasePage() {
  const { id = '' } = useParams();
  const { source } = usePortal();
  const loaded = useAsync(() => source.protectionCase(id), [source, id]);
  const [current, setCurrent] = useState<ProtectionCaseDetail | null>(null);
  const c = current ?? loaded.data;

  return (
    <div className="canvas">
      <div className="page">
        <p className="crumbs">
          <Link to="/protection">Protection de l'enfant</Link>
          <span aria-hidden="true">›</span>
          <span>{c?.childRef ?? 'Dossier'}</span>
        </p>
        {loaded.error ? (
          <div className="notice error" role="alert">
            {loaded.error.message}
          </div>
        ) : !c ? (
          <p className="empty" role="status">
            Chargement du dossier…
          </p>
        ) : (
          <CaseBody c={c} onChange={setCurrent} />
        )}
      </div>
    </div>
  );
}

function CaseBody({ c, onChange }: { c: ProtectionCaseDetail; onChange: (d: ProtectionCaseDetail) => void }) {
  const latest = c.evaluations[0];
  const eff = latest ? effectiveEvaluation(latest) : null;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>
            {c.firstName ?? c.childRef} <span className="tag">{c.childRef}</span>
          </h1>
          <p className="sub">
            {[c.sex ? SEX_LABELS[c.sex] : null, c.ageAtHouseholdVisit != null ? `${c.ageAtHouseholdVisit} ans à l'enquête ménage` : null, c.siteName].filter(Boolean).join(' · ')}
          </p>
        </div>
        <PriorityChip priority={c.priority} />
      </div>

      <dl className="facts">
        <div>
          <dt>Statut</dt>
          <dd>
            {STATUS_LABELS[c.status]}
            {c.qualifiedBy && (
              <span className="dd-sub">
                par {c.qualifiedBy}, {formatDate(c.qualifiedAt)}
              </span>
            )}
          </dd>
        </div>
        <div>
          <dt>Résultat sur le travail</dt>
          <dd>{eff ? RESULT_LABELS[eff.resultatTravail] : '—'}</dd>
        </div>
        <div>
          <dt>Évaluation</dt>
          <dd>{eff ? COMPLETENESS_LABELS[eff.completude] : '—'}</dd>
        </div>
        <div>
          <dt>Suivi par</dt>
          <dd>
            {c.assigneeName ?? 'Personne'}
            {c.dueOn && <span className="dd-sub">échéance {formatDate(c.dueOn)}</span>}
          </dd>
        </div>
      </dl>

      <div className="case-cols">
        <div>
          {latest && eff && <WhyThisSignal entry={latest} />}
          {c.householdSignals.length > 0 && (
            <section className="block">
              <h2 className="section-title">Contexte du ménage</h2>
              <p className="muted">Signaux du ménage, jamais attribués à un enfant en particulier.</p>
              <ul className="plain-list">
                {c.householdSignals.map((s) => (
                  <li key={s}>{HOUSEHOLD_SIGNAL_LABELS[s] ?? s}</li>
                ))}
              </ul>
            </section>
          )}
          {c.evaluations.length > 1 && (
            <section className="block">
              <h2 className="section-title">Évaluations précédentes</h2>
              <ul className="plain-list">
                {c.evaluations.slice(1).map((e) => (
                  <li key={e.id}>
                    {formatDate(e.visitDate ?? e.createdAt)} · révision {e.responseRevision} · {RESULT_LABELS[effectiveEvaluation(e).resultatTravail]} · {e.ruleSetVersion}
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section className="block">
            <h2 className="section-title">Historique</h2>
            <ol className="plain-list">
              {c.events.map((e, i) => (
                <li key={i}>
                  <span className="num">{formatDateTime(e.at)}</span> — {eventLabel(e)}
                  {e.by ? ` (${e.by})` : ''}
                </li>
              ))}
            </ol>
          </section>
        </div>
        <div className="case-side">
          <Decision c={c} onChange={onChange} />
          <Assign c={c} onChange={onChange} />
          <Followups c={c} onChange={onChange} />
        </div>
      </div>
    </>
  );
}

function WhyThisSignal({ entry }: { entry: EvaluationEntry }) {
  const eff = effectiveEvaluation(entry);
  const reasons = eff.motifs.filter((m) => m.regle !== 'PE08');
  return (
    <section aria-labelledby="pourquoi">
      <h2 id="pourquoi" className="section-title">
        Pourquoi ce signal ?
      </h2>
      <p className="muted">
        Enquête du {formatDate(entry.visitDate ?? entry.createdAt)}
        {entry.agentName ? ` par ${entry.agentName}` : ''} · questionnaire version {entry.templateVersion} · règles {entry.ruleSetVersion} · moteur {entry.engineVersion}
      </p>
      {entry.divergence && (
        <div className="notice warning" role="note">
          <span>
            Le recalcul du serveur diffère du téléphone
            {entry.divergenceDetail ? ` (${Object.keys(entry.divergenceDetail).join(', ')})` : ''}. Le résultat du serveur est affiché.
          </span>
        </div>
      )}
      {entry.divergence === null && <p className="help">Pas encore recalculé par le serveur : résultat du téléphone.</p>}
      {reasons.length > 0 ? (
        <ul className="reason-list">
          {reasons.map((m, i) => (
            <ReasonCard key={`${m.regle}-${i}`} reason={m} />
          ))}
        </ul>
      ) : (
        <p>Aucun motif de travail des enfants relevé par cette visite.</p>
      )}
      <div className="block">
        <h3>Action proposée</h3>
        <p>{eff.action}</p>
      </div>
      {eff.controlesNonResolus.length > 0 && (
        <div className="block">
          <h3>Ce qu'on ne sait pas encore</h3>
          <ul className="plain-list">
            {eff.controlesNonResolus.map((u) => (
              <li key={u}>{unresolvedLabel(u)}</li>
            ))}
          </ul>
        </div>
      )}
      {eff.contradictions.length > 0 && (
        <div className="block">
          <h3>Contradictions gardées</h3>
          <ul className="plain-list">
            {eff.contradictions.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </div>
      )}
      {eff.contexte.length > 0 && (
        <div className="block">
          <h3>Contexte à vérifier (pas un motif)</h3>
          <ul className="plain-list">
            {eff.contexte.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function useSave(onChange: (d: ProtectionCaseDetail) => void) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const run = async (action: () => Promise<ProtectionCaseDetail>, ok: string) => {
    setBusy(true);
    setMessage(null);
    try {
      onChange(await action());
      setMessage({ kind: 'ok', text: ok });
      return true;
    } catch (e) {
      setMessage({ kind: 'error', text: (e as Error).message });
      return false;
    } finally {
      setBusy(false);
    }
  };
  const note = message && (
    <p className={message.kind === 'ok' ? 'form-ok' : 'form-error'} role={message.kind === 'ok' ? 'status' : 'alert'}>
      {message.text}
    </p>
  );
  return { busy, run, note };
}

function Decision({ c, onChange }: { c: ProtectionCaseDetail; onChange: (d: ProtectionCaseDetail) => void }) {
  const { source } = usePortal();
  const [status, setStatus] = useState<CaseStatus>(c.status === 'A_QUALIFIER' ? 'EN_VERIFICATION' : c.status);
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const { busy, run, note } = useSave(onChange);
  const ids = { status: useId(), reason: useId(), err: useId() };
  const problem = reasonError(reason);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (problem) return;
    if (await run(() => source.protectionQualify(c.id, status, reason.trim()), 'Décision enregistrée.')) {
      setReason('');
      setTouched(false);
    }
  };
  return (
    <section className="panel form-panel" aria-labelledby="decision">
      <form className="dialog-form" onSubmit={submit} noValidate>
        <h2 id="decision" className="section-title">
          Décision
        </h2>
        <p className="muted">Rien n'est confirmé ni clos automatiquement. Chaque décision est motivée et tracée.</p>
        <div className="field">
          <label htmlFor={ids.status}>Nouveau statut</label>
          <select id={ids.status} value={status} onChange={(e) => setStatus(e.target.value as CaseStatus)}>
            {QUALIFY_CHOICES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={ids.reason}>Motif de la décision</label>
          <textarea
            id={ids.reason}
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            onBlur={() => setTouched(true)}
            aria-invalid={touched && !!problem}
            aria-describedby={touched && problem ? ids.err : undefined}
          />
          {touched && problem && (
            <p id={ids.err} className="form-error">
              {problem}
            </p>
          )}
        </div>
        <button type="submit" className="button" disabled={busy}>
          Enregistrer la décision
        </button>
        {note}
      </form>
    </section>
  );
}

function Assign({ c, onChange }: { c: ProtectionCaseDetail; onChange: (d: ProtectionCaseDetail) => void }) {
  const { source } = usePortal();
  const staff = useAsync(() => source.protectionStaff(), [source]);
  const [assignee, setAssignee] = useState(c.assigneeId ?? '');
  const [due, setDue] = useState(c.dueOn ?? '');
  const { busy, run, note } = useSave(onChange);
  const ids = { who: useId(), due: useId() };
  return (
    <section className="panel form-panel" aria-labelledby="responsable">
      <form
        className="dialog-form"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => source.protectionAssign(c.id, assignee || null, due || null), 'Responsable et échéance enregistrés.');
        }}
      >
        <h2 id="responsable" className="section-title">
          Responsable et échéance
        </h2>
        <div className="field">
          <label htmlFor={ids.who}>Suivi par</label>
          <select id={ids.who} value={assignee} onChange={(e) => setAssignee(e.target.value)}>
            <option value="">Personne</option>
            {staff.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.fullName}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={ids.due}>Échéance</label>
          <input id={ids.due} type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        </div>
        <button type="submit" className="button ghost" disabled={busy}>
          Enregistrer
        </button>
        {note}
      </form>
    </section>
  );
}

function Followups({ c, onChange }: { c: ProtectionCaseDetail; onChange: (d: ProtectionCaseDetail) => void }) {
  const { source } = usePortal();
  const [kind, setKind] = useState<FollowupKind>('VISITE');
  const [planned, setPlanned] = useState('');
  const [done, setDone] = useState('');
  const [text, setText] = useState('');
  const { busy, run, note } = useSave(onChange);
  const ids = { kind: useId(), planned: useId(), done: useId(), text: useId() };
  return (
    <section className="panel form-panel" aria-labelledby="suivi">
      <h2 id="suivi" className="section-title">
        Visites de suivi
      </h2>
      {c.followups.length === 0 ? (
        <p className="muted">Aucun suivi enregistré.</p>
      ) : (
        <ul className="plain-list">
          {c.followups.map((f) => (
            <li key={f.id}>
              <b>{FOLLOWUP_LABELS[f.kind]}</b> · {f.doneOn ? `fait le ${formatDate(f.doneOn)}` : `prévu le ${formatDate(f.plannedOn)}`}
              {f.by ? ` · ${f.by}` : ''}
              {f.note && <div className="sub">{f.note}</div>}
            </li>
          ))}
        </ul>
      )}
      <form
        className="dialog-form" style={{ marginTop: 16 }}
        onSubmit={async (e) => {
          e.preventDefault();
          if (await run(() => source.protectionAddFollowup(c.id, { kind, plannedOn: planned || null, doneOn: done || null, note: text }), 'Suivi ajouté.')) {
            setPlanned('');
            setDone('');
            setText('');
          }
        }}
      >
        <div className="field">
          <label htmlFor={ids.kind}>Type</label>
          <select id={ids.kind} value={kind} onChange={(e) => setKind(e.target.value as FollowupKind)}>
            {(Object.keys(FOLLOWUP_LABELS) as FollowupKind[]).map((k) => (
              <option key={k} value={k}>
                {FOLLOWUP_LABELS[k]}
              </option>
            ))}
          </select>
        </div>
        <div className="field-row">
          <div className="field">
            <label htmlFor={ids.planned}>Prévu le</label>
            <input id={ids.planned} type="date" value={planned} onChange={(e) => setPlanned(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor={ids.done}>Fait le</label>
            <input id={ids.done} type="date" value={done} onChange={(e) => setDone(e.target.value)} />
          </div>
        </div>
        <div className="field">
          <label htmlFor={ids.text}>Note (facultatif)</label>
          <textarea id={ids.text} rows={2} value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        <button type="submit" className="button ghost" disabled={busy}>
          Ajouter le suivi
        </button>
        {note}
      </form>
    </section>
  );
}
