import { useId, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Dialog } from '../../components/Dialog';
import { useAsync, usePortal } from '../../data/portal';
import {
  CALENDAR_LABELS,
  caseDeadlines,
  decisionLabel,
  FACT_LABELS,
  FINDING_LABELS,
  FOLLOWUP_LABELS,
  FOLLOWUP_STATE_LABELS,
  LINK_LABELS,
  NEXT_STATUS,
  nextVisitWindow,
  openQuestions,
  ORIGIN_LABELS,
  POLICY,
  reasonError,
  severityOf,
  STATUS_LABELS,
  zoneText,
  type CaseLink,
  type CaseStatus,
  type FactOrigin,
  type FactValue,
  type Finding,
  type Followup,
  type FollowupKind,
  type FollowupState,
  type ProtectionCaseDetail,
  type VisitInput,
  type ZoneOption,
} from '../../domain/protection';
import { formatDate, formatDayKey } from '../../lib/format';
import { Actions, Area, Text } from './CasePlan';
import { useSave, type OnCase } from './useSave';

type Props = { c: ProtectionCaseDetail; onChange: OnCase };

/** Only the decisions the server allows from this status, each with a written reason. */
export function Decision({ c, onChange }: Props) {
  const choices = NEXT_STATUS[c.status].filter((s) => (s === 'RESOLU' ? c.may.close : s === 'EN_REMEDIATION' || s === 'EN_SUIVI' ? c.may.support : c.may.qualify));
  const [status, setStatus] = useState<CaseStatus>(choices[0] ?? c.status);
  const [reason, setReason] = useState('');
  const [identified, setIdentified] = useState(c.identifiedOn ?? '');
  const [views, setViews] = useState({ child: '', adult: '' });
  const [touched, setTouched] = useState(false);
  const { busy, save, note } = useSave(c, onChange);
  const ids = { status: useId(), reason: useId(), err: useId() };
  const problem = reasonError(reason);
  const confirming = status === 'CONFIRME' && c.status !== 'RESOLU';
  const planning = status === 'EN_REMEDIATION' && c.status === 'CONFIRME';
  const closing = status === 'RESOLU';
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (problem) return;
    await save(
      { type: 'decide', status, reason: reason.trim(), data: { ...(confirming ? { identifiedOn: identified } : {}), ...(planning ? { childView: views.child, adultView: views.adult } : {}) } },
      'Décision enregistrée.'
    );
  };
  if (!choices.length) return null;
  return (
    <section className="panel form-panel" aria-labelledby="decision">
      <form className="dialog-form" onSubmit={submit} noValidate>
        <h2 id="decision" className="section-title">
          Décision
        </h2>
        <p className="muted">Rien n’est confirmé ni résolu automatiquement. Chaque décision est écrite et gardée.</p>
        <fieldset className="checks">
          <legend className="sr-only">Quelle décision ?</legend>
          {choices.map((s) => (
            <label key={s} className="check">
              <input type="radio" name={ids.status} checked={status === s} onChange={() => setStatus(s)} />
              {decisionLabel(c.status, s)}
            </label>
          ))}
        </fieldset>
        {closing && <Conditions c={c} />}
        {confirming && (
          <Text label="Date où l’enfant a été identifié (pas la date de saisie)" type="date" value={identified} max={c.today} onChange={setIdentified} />
        )}
        {planning && (
          <>
            <Area label="Avis de l’enfant sur le plan, ou pourquoi il n’a pas pu être recueilli sans risque" value={views.child} onChange={(child) => setViews((v) => ({ ...v, child }))} optional />
            <Area label="Avis d’un adulte protecteur (facultatif)" value={views.adult} onChange={(adult) => setViews((v) => ({ ...v, adult }))} optional />
          </>
        )}
        <div className="field">
          <label htmlFor={ids.reason}>{closing ? 'Justification et références' : 'Motif de la décision'}</label>
          <textarea
            id={ids.reason}
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            aria-invalid={touched && !!problem}
            aria-describedby={touched && problem ? ids.err : undefined}
          />
          {touched && problem && (
            <p id={ids.err} className="form-error">
              {problem}
            </p>
          )}
        </div>
        <button type="submit" className="button" disabled={busy || (closing && c.blockers.length > 0)}>
          Enregistrer la décision
        </button>
        {note}
      </form>
    </section>
  );
}

/** What the closing rule still asks, as the server computed it. */
const Conditions = ({ c }: { c: ProtectionCaseDetail }) =>
  c.blockers.length === 0 ? (
    <p className="help">Les conditions sont réunies.</p>
  ) : (
    <div className="help warn">
      Pas encore possible :
      <ul className="plain-list">
        {c.blockers.map((b) => (
          <li key={b}>{b}</li>
        ))}
      </ul>
    </div>
  );

export function Assign({ c, onChange }: Props) {
  const { source } = usePortal();
  const staff = useAsync(() => source.protectionStaff(), [source]);
  const [assignee, setAssignee] = useState(c.assigneeId ?? '');
  const [due, setDue] = useState(c.dueOn ?? '');
  const { busy, save, note } = useSave(c, onChange);
  const who = useId();
  return (
    <section className="panel form-panel" aria-labelledby="responsable">
      <form
        className="dialog-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save({ type: 'assign', assigneeId: assignee || null, dueOn: due || null }, 'Responsable et échéance enregistrés.');
        }}
      >
        <h2 id="responsable" className="section-title">
          Responsable du dossier
        </h2>
        <div className="field">
          <label htmlFor={who}>Suivi par</label>
          <select id={who} value={assignee} onChange={(e) => setAssignee(e.target.value)}>
            <option value="">Personne</option>
            {staff.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.fullName}
              </option>
            ))}
          </select>
        </div>
        <Text label="À examiner avant le" type="date" value={due} onChange={setDue} />
        <button type="submit" className="button ghost" disabled={busy}>
          Enregistrer
        </button>
        {note}
      </form>
    </section>
  );
}

const KINDS: Record<ZoneOption['kind'], string> = { VILLAGE: 'Villages', SECTEUR: 'Secteurs', SITE: 'Sites' };

/** Where the facts happened: chosen by a person from the reference lists, with its history. */
export function ZonePanel({ c, onChange }: Props) {
  const { source } = usePortal();
  const options = useAsync(() => source.protectionZones(), [source]);
  const current = c.zones[0] ?? null;
  const [zone, setZone] = useState(current?.zoneKey ?? '');
  const [other, setOther] = useState(current?.otherPlaces ?? '');
  const { busy, save, note } = useSave(c, onChange);
  const id = useId();
  return (
    <section className="panel form-panel" aria-labelledby="zone">
      <form
        className="dialog-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save({ type: 'zone', zoneKey: zone || null, other }, 'Zone enregistrée.');
        }}
      >
        <h2 id="zone" className="section-title">
          Zone des faits
        </h2>
        <p className="muted">Là où le travail a eu lieu, pas le domicile ni la position de l’agent.</p>
        <div className="field">
          <label htmlFor={id}>Zone principale</label>
          <select id={id} value={zone} onChange={(e) => setZone(e.target.value)}>
            <option value="">Zone à préciser</option>
            {(Object.keys(KINDS) as ZoneOption['kind'][]).map((k) => {
              const items = (options.data ?? []).filter((z) => z.kind === k);
              return (
                items.length > 0 && (
                  <optgroup key={k} label={KINDS[k]}>
                    {items.map((z) => (
                      <option key={z.key} value={z.key}>
                        {[zoneText(z), z.department].filter(Boolean).join(', ')}
                      </option>
                    ))}
                  </optgroup>
                )
              );
            })}
          </select>
        </div>
        <Text label="Autres lieux des faits (facultatif)" value={other} onChange={setOther} />
        <button type="submit" className="button ghost" disabled={busy || !c.may.qualify}>
          Enregistrer la zone
        </button>
        {note}
        {c.zones.length > 1 && (
          <details>
            <summary>Zones précédentes</summary>
            <ul className="plain-list">
              {c.zones.slice(1).map((z) => (
                <li key={z.at}>
                  {zoneText(z)}, choisie le {formatDate(z.at)}
                  {z.by ? ` par ${z.by}` : ''}
                </li>
              ))}
            </ul>
          </details>
        )}
      </form>
    </section>
  );
}

const DEADLINE: Record<string, [string, string]> = { FAIT: ['ok', 'Fait'], FAIT_EN_RETARD: ['wait', 'Fait en retard'], EN_RETARD: ['danger', 'En retard'], A_VENIR: ['', 'À venir'], A_CONTROLER: ['wait', 'Date passée, à contrôler'] };

export function Deadlines({ c }: { c: ProtectionCaseDetail }) {
  const list = caseDeadlines(c);
  if (!list.length) return null;
  return (
    <section className="panel form-panel" aria-labelledby="echeances">
      <h2 id="echeances" className="section-title">
        Échéances
      </h2>
      <ul className="deadlines">
        {list.map((d) => (
          <li key={d.code}>
            <span className={`chip ${DEADLINE[d.state]![0]}`}>{DEADLINE[d.state]![1]}</span>
            <b>{d.title}</b>
            <span className="sub num">{d.from ? `entre le ${formatDayKey(d.from)} et le ${formatDayKey(d.due)}` : `avant le ${formatDayKey(d.due)}`}</span>
            <span className="sub">
              {CALENDAR_LABELS[d.calendar]}
              {!d.sourceRead && ', texte officiel non relu'}
            </span>
          </li>
        ))}
      </ul>
      <p className="help">Repères validés pour la SCPB le 28 décembre 2026. N’attendez jamais une date pour traiter un danger.</p>
    </section>
  );
}

/** What the zone and « Dates et accès » forms say, for an account that changes nothing. */
export function ReadOnlyDetails({ c }: { c: ProtectionCaseDetail }) {
  const day = (d: string | null) => (d ? formatDayKey(d) : '—');
  return (
    <section className="panel form-panel" aria-labelledby="dates">
      <h2 id="dates" className="section-title">
        Zone et dates
      </h2>
      <ul className="plain-list">
        <li>Zone des faits : {zoneText(c.zones[0] ?? { name: null })}</li>
        {c.zones[0]?.otherPlaces && <li>Autres lieux : {c.zones[0].otherPlaces}</li>}
        {c.zones.slice(1).map((z) => (
          <li key={z.at}>
            Zone précédente, choisie le {formatDate(z.at)} : {zoneText(z)}
          </li>
        ))}
        <li>Enfant identifié le : {day(c.identifiedOn)}</li>
        <li>Plainte reçue le : {day(c.complaintOn)}</li>
        <li>Dernier jour de l’audit : {day(c.auditLastDay)}</li>
        <li>État du suivi : {FOLLOWUP_STATE_LABELS[c.followupState]}</li>
      </ul>
    </section>
  );
}

/** Dates kept apart, follow-up impossible or transferred, restricted access. */
export function DetailsPanel({ c, onChange }: Props) {
  const [v, setV] = useState({ identifiedOn: c.identifiedOn ?? '', complaintOn: c.complaintOn ?? '', auditLastDay: c.auditLastDay ?? '' });
  const [state, setState] = useState<FollowupState>(c.followupState);
  const [why, setWhy] = useState(c.followupStateNote ?? '');
  const [restricted, setRestricted] = useState(c.restricted);
  const { busy, save, note } = useSave(c, onChange);
  const id = useId();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save({ type: 'details', data: { ...v, followupState: state, followupStateNote: state === 'NORMAL' ? '' : why, ...(restricted !== c.restricted ? { restricted } : {}) } }, 'Dossier mis à jour.');
  };
  return (
    <section className="panel form-panel">
      <details>
        <summary>
          <b>Dates et accès</b>
        </summary>
        <form className="dialog-form" onSubmit={submit}>
          <Text label="Enfant identifié le" type="date" value={v.identifiedOn} max={c.today} onChange={(identifiedOn) => setV((o) => ({ ...o, identifiedOn }))} />
          <Text label="Plainte reçue le (si le cas vient d’une plainte)" type="date" value={v.complaintOn} max={c.today} onChange={(complaintOn) => setV((o) => ({ ...o, complaintOn }))} />
          <Text label="Dernier jour de l’audit (si un auditeur a trouvé le cas)" type="date" value={v.auditLastDay} max={c.today} onChange={(auditLastDay) => setV((o) => ({ ...o, auditLastDay }))} />
          <div className="field">
            <label htmlFor={id}>État du suivi</label>
            <select id={id} value={state} onChange={(e) => setState(e.target.value as FollowupState)}>
              {(Object.keys(FOLLOWUP_STATE_LABELS) as FollowupState[]).map((s) => (
                <option key={s} value={s}>
                  {FOLLOWUP_STATE_LABELS[s]}
                </option>
              ))}
            </select>
            {state !== 'NORMAL' && <p className="help">Le cas reste ouvert : un départ du ménage ou un transfert ne le résout pas.</p>}
          </div>
          {state !== 'NORMAL' && <Area label="Pourquoi, et qui doit reprendre ?" value={why} onChange={setWhy} />}
          <label className="check">
            <input type="checkbox" checked={restricted} onChange={(e) => setRestricted(e.target.checked)} />
            Limiter l’accès au circuit de protection spécialisée
          </label>
          <button type="submit" className="button ghost" disabled={busy || !c.may.support}>
            Enregistrer
          </button>
          {note}
        </form>
      </details>
    </section>
  );
}

/** Another case that may be the same child: nothing is joined without a person. */
export function Links({ c, onChange }: Props) {
  const [deciding, setDeciding] = useState<CaseLink | null>(null);
  if (!c.links.length) return null;
  return (
    <section className="block" aria-labelledby="liens">
      <h2 id="liens" className="section-title">
        Rapprochement avec un autre dossier
      </h2>
      <ul className="mini-list">
        {c.links.map((l) => (
          <li key={l.id}>
            <span className="mini-main">
              {l.canOpen ? <Link to={`/protection/${l.otherId}`}>{l.otherRef}</Link> : <b>{l.otherRef}</b>}
              <span className="muted">
                {STATUS_LABELS[l.otherStatus]} · {l.status === 'A_VERIFIER' ? 'même planteur, autre enquête ménage' : LINK_LABELS[l.status]}
              </span>
            </span>
            {l.status === 'A_VERIFIER' && c.may.qualify && (
              <button type="button" className="button ghost small" onClick={() => setDeciding(l)}>
                Décider<span className="sr-only"> pour {l.otherRef}</span>
              </button>
            )}
          </li>
        ))}
      </ul>
      {deciding && <LinkDialog c={c} link={deciding} onClose={() => setDeciding(null)} onChange={onChange} />}
    </section>
  );
}

function LinkDialog({ c, link, onClose, onChange }: Props & { link: CaseLink; onClose: () => void }) {
  const [status, setStatus] = useState<Exclude<CaseLink['status'], 'A_VERIFIER'> | null>(null);
  const [text, setText] = useState('');
  const { busy, save, note } = useSave(c, onChange);
  const name = useId();
  return (
    <Dialog title="Est-ce le même enfant ?" description={`Dossiers ${c.childRef} et ${link.otherRef}. Un nom, un âge ou un lieu proche ne suffit pas : vérifiez avec le ménage.`} onClose={onClose}>
      <form
        className="dialog-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (status && (await save({ type: 'link', id: link.id, status, note: text }, 'Rapprochement enregistré.'))) onClose();
        }}
      >
        <fieldset className="checks">
          <legend className="sr-only">Votre décision</legend>
          {(['MEME_DOSSIER', 'AUTRE_EPISODE', 'AUTRE_ENFANT'] as const).map((s) => (
            <label key={s} className="check">
              <input type="radio" name={name} required checked={status === s} onChange={() => setStatus(s)} />
              {LINK_LABELS[s]}
            </label>
          ))}
        </fieldset>
        <Area label="Comment avez-vous vérifié ?" value={text} onChange={setText} />
        {note}
        <Actions onClose={onClose} busy={busy} label="Enregistrer" />
      </form>
    </Dialog>
  );
}

const SEVERITY = { GRAVE: 'Cas grave : au moins une réponse est « oui ».', NON_GRAVE: 'Cas non grave selon les quatre réponses.', A_COMPLETER: 'Gravité à compléter : une réponse manque.' };

/** What the surveys do not say: questions for the authorised staff, and the answers already given. */
export function Questions({ c, onChange }: Props) {
  const [asking, setAsking] = useState<string | null>(null);
  const open = openQuestions(c);
  const first = open.filter((q) => q.first);
  const rest = open.filter((q) => !q.first);
  const line = (key: string, text: string, unknown: boolean) => (
    <li key={key}>
      <span className="mini-main">
        {text}
        {unknown && <span className="muted">réponse actuelle : ne sait pas</span>}
      </span>
      {c.may.qualify && (
        <button type="button" className="button ghost small" onClick={() => setAsking(key)}>
          Répondre<span className="sr-only"> : {text}</span>
        </button>
      )}
    </li>
  );
  return (
    <section className="block" aria-labelledby="questions">
      <h2 id="questions" className="section-title">
        Ce qu’il faut encore vérifier
      </h2>
      <p className="muted">Posez ces questions seulement si c’est sans risque pour l’enfant, et une seule fois. Les réponses affinent les mesures proposées.</p>
      <ul className="mini-list">{first.map((q) => line(q.key, q.text, q.answer === 'INCONNU'))}</ul>
      {rest.length > 0 && (
        <details>
          <summary>
            Autres questions <span className="count">{rest.length}</span>
          </summary>
          <ul className="mini-list">{rest.map((q) => line(q.key, q.text, q.answer === 'INCONNU'))}</ul>
        </details>
      )}
      <details>
        <summary>Gravité (test Rainforest Alliance)</summary>
        <p>{SEVERITY[severityOf(c)]}</p>
        <ul className="mini-list">
          {POLICY.gravite.map((k) => {
            const f = c.facts.find((x) => x.key === k);
            return line(k, `${POLICY.questions[k]}${f && f.value !== 'INCONNU' ? ` ${FACT_LABELS[f.value]}.` : ''}`, f?.value === 'INCONNU');
          })}
        </ul>
        <p className="help">Test décrit par la mission. À relire sur le texte officiel avant de s’en servir en audit.</p>
      </details>
      {c.facts.length > 0 && (
        <details open>
          <summary>
            Réponses notées <span className="count">{c.facts.length}</span>
          </summary>
          <ul className="plain-list">
            {c.facts.map((f) => (
              <li key={f.id}>
                {POLICY.questions[f.key] ?? f.key} <b>{FACT_LABELS[f.value]}</b>
                <div className="sub">
                  {ORIGIN_LABELS[f.origin]}, le {formatDayKey(f.factOn)}
                  {f.by ? ` · noté par ${f.by}` : ''}
                  {f.note ? ` · ${f.note}` : ''}
                </div>
              </li>
            ))}
          </ul>
        </details>
      )}
      {asking && <FactDialog c={c} question={asking} onClose={() => setAsking(null)} onChange={onChange} />}
    </section>
  );
}

function FactDialog({ c, question, onClose, onChange }: Props & { question: string; onClose: () => void }) {
  const [value, setValue] = useState<FactValue | null>(null);
  const [origin, setOrigin] = useState<FactOrigin | ''>('');
  const [on, setOn] = useState(c.today);
  const [text, setText] = useState('');
  const { busy, save, note } = useSave(c, onChange);
  const ids = { value: useId(), origin: useId() };
  const restricts = POLICY.circuitSpecialise.constats.includes(question) && value === 'OUI';
  return (
    <Dialog title={POLICY.questions[question] ?? question} onClose={onClose}>
      <form
        className="dialog-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (value && origin && (await save({ type: 'fact', data: { key: question, value, factOn: on, origin, note: text } }, 'Réponse notée.'))) onClose();
        }}
      >
        <fieldset className="checks inline">
          <legend className="sr-only">Réponse</legend>
          {(Object.keys(FACT_LABELS) as FactValue[]).map((v) => (
            <label key={v} className="check">
              <input type="radio" name={ids.value} required checked={value === v} onChange={() => setValue(v)} />
              {FACT_LABELS[v]}
            </label>
          ))}
        </fieldset>
        {restricts && <p className="help warn">L’accès au dossier sera tout de suite limité au circuit de protection spécialisée. Vous ne pourrez peut-être plus l’ouvrir.</p>}
        <div className="field">
          <label htmlFor={ids.origin}>D’où vient la réponse ?</label>
          <select id={ids.origin} required value={origin} onChange={(e) => setOrigin(e.target.value as FactOrigin)}>
            <option value="">Choisir</option>
            {(Object.keys(ORIGIN_LABELS) as FactOrigin[]).map((o) => (
              <option key={o} value={o}>
                {ORIGIN_LABELS[o]}
              </option>
            ))}
          </select>
        </div>
        <Text label="Date du constat" type="date" value={on} max={c.today} onChange={setOn} required />
        <Area label="Note courte (facultatif, sans récit détaillé)" value={text} onChange={setText} optional />
        {note}
        <Actions onClose={onClose} busy={busy} label="Enregistrer" />
      </form>
    </Dialog>
  );
}

type Recording = { planned?: Followup; planning: boolean };

export function Visits({ c, onChange }: Props) {
  const [recording, setRecording] = useState<Recording | null>(null);
  const next = nextVisitWindow(c.followups.filter((f) => f.cycle === c.cycle));
  const canAdd = c.may.support;
  return (
    <section className="block" aria-labelledby="visites">
      <h2 id="visites" className="section-title">
        Visites de suivi
      </h2>
      <p className="muted">
        Pour déclarer un cas résolu, il faut deux visites de suite, en personne avec l’enfant, sans travail constaté, à un écart de 3 à 6 mois.
        {next && c.status === 'EN_SUIVI' && c.blockers.length > 0 && (
          <b>
            {' '}
            La visite suivante peut compter entre le {formatDayKey(next.from)} et le {formatDayKey(next.to)}.
          </b>
        )}
      </p>
      {c.followups.length === 0 ? (
        <p>Aucune visite enregistrée.</p>
      ) : (
        <ul className="reason-list">
          {c.followups.map((f) => (
            <VisitItem key={f.id} f={f} c={c} onRecord={canAdd && !f.doneOn && f.cycle === c.cycle ? () => setRecording({ planned: f, planning: false }) : undefined} />
          ))}
        </ul>
      )}
      {canAdd && (
        <div className="row-actions">
          <button type="button" className="button ghost" onClick={() => setRecording({ planning: false })}>
            Enregistrer une visite faite
          </button>
          <button type="button" className="button ghost" onClick={() => setRecording({ planning: true })}>
            Prévoir une visite
          </button>
        </div>
      )}
      {recording && <VisitDialog c={c} recording={recording} onClose={() => setRecording(null)} onChange={onChange} />}
    </section>
  );
}

function VisitItem({ f, c, onRecord }: { f: Followup; c: ProtectionCaseDetail; onRecord?: () => void }) {
  const late = !f.doneOn && !!f.plannedOn && f.plannedOn < c.today;
  const flags = [f.dangerNow && 'danger actuel', f.needsOpen && 'besoin non traité', f.contradiction && 'contradiction importante', f.workElsewhere && 'travail sur un autre site ou une autre tâche'].filter(Boolean);
  return (
    <li className="reason">
      <div className="reason-head">
        <b>{FOLLOWUP_LABELS[f.kind]}</b>
        <span className="num">{f.doneOn ? `faite le ${formatDayKey(f.doneOn)}` : `prévue le ${formatDayKey(f.plannedOn!)}`}</span>
        {f.finding && <span className={`chip ${f.finding === 'ABSENCE' ? 'ok' : f.finding === 'PERSISTE' ? 'danger' : 'wait'}`}>{FINDING_LABELS[f.finding]}</span>}
        {late && <span className="chip danger">En retard</span>}
        {f.doneOn && f.plannedOn && f.doneOn > f.plannedOn && <span className="chip">prévue le {formatDayKey(f.plannedOn)}</span>}
        {f.cycle !== c.cycle && <span className="chip">Suivi précédent</span>}
        {onRecord && (
          <button type="button" className="button ghost small push" onClick={onRecord}>
            Enregistrer la visite
          </button>
        )}
      </div>
      {f.doneOn && f.finding && !(f.inPerson && f.childInterviewed) && <p className="sub">Sans entretien en personne avec l’enfant : cette visite ne compte pas pour la résolution.</p>}
      {flags.length > 0 && <p className="measure-note">Signalé : {flags.join(' ; ')}.</p>}
      {f.schooling && <p className="measure-note">École : {f.schooling}</p>}
      {f.support && <p className="measure-note">Aide reçue : {f.support}</p>}
      {f.nextSteps && <p className="measure-note">Suite : {f.nextSteps}</p>}
      {f.note && <p className="measure-note">{f.note}</p>}
      {f.by && <p className="sub">{f.by}</p>}
    </li>
  );
}

function YesNo({ label, value, onChange }: { label: string; value: boolean | undefined; onChange: (v: boolean) => void }) {
  const name = useId();
  return (
    <fieldset className="checks yesno">
      <legend>{label}</legend>
      {[true, false].map((v) => (
        <label key={String(v)} className="check">
          <input type="radio" name={name} required checked={value === v} onChange={() => onChange(v)} />
          {v ? 'Oui' : 'Non'}
        </label>
      ))}
    </fieldset>
  );
}

function VisitDialog({ c, recording, onClose, onChange }: Props & { recording: Recording; onClose: () => void }) {
  const { planned, planning } = recording;
  const [v, setV] = useState<VisitInput>({ kind: planned?.kind ?? 'VISITE', plannedOn: planned?.plannedOn ?? '', doneOn: planning ? '' : c.today });
  const { busy, save, note } = useSave(c, onChange);
  const ids = { kind: useId(), finding: useId() };
  const set = <K extends keyof VisitInput>(k: K) => (value: VisitInput[K]) => setV((o) => ({ ...o, [k]: value }));
  const visit = v.kind === 'VISITE' || v.kind === 'SECURITE';
  const met = !!(v.inPerson && v.childInterviewed);
  const kinds = (Object.keys(FOLLOWUP_LABELS) as FollowupKind[]).filter((k) => !planning || k === 'VISITE' || k === 'SECURITE');
  return (
    <Dialog
      title={planning ? 'Prévoir une visite' : 'Enregistrer une visite faite'}
      description={planning ? undefined : 'Indiquez la vraie date de la visite, même si elle est en retard. Une visite enregistrée ne se modifie plus.'}
      onClose={onClose}
    >
      <form
        className="dialog-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await save({ type: 'visit', id: planned?.id ?? null, data: v }, planning ? 'Visite prévue.' : 'Visite enregistrée.')) onClose();
        }}
      >
        {!planned && (
          <div className="field">
            <label htmlFor={ids.kind}>Type</label>
            <select id={ids.kind} value={v.kind} onChange={(e) => set('kind')(e.target.value as FollowupKind)}>
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {FOLLOWUP_LABELS[k]}
                </option>
              ))}
            </select>
            {v.kind === 'SECURITE' && <p className="help">Possible à tout moment. Elle ne compte pas parmi les deux visites de la résolution.</p>}
          </div>
        )}
        {planning ? (
          <Text label="Date prévue" type="date" value={v.plannedOn ?? ''} min={c.today} onChange={set('plannedOn')} required />
        ) : (
          <Text label="Date réelle" type="date" value={v.doneOn ?? ''} max={c.today} onChange={set('doneOn')} required />
        )}
        {!planning && visit && (
          <>
            <YesNo label="La visite a-t-elle eu lieu en personne ?" value={v.inPerson} onChange={set('inPerson')} />
            <YesNo label="L’enfant a-t-il été entendu en personne ?" value={v.childInterviewed} onChange={set('childInterviewed')} />
            <YesNo label="Travaille-t-il sur un autre site ou à une autre tâche ?" value={v.workElsewhere} onChange={set('workElsewhere')} />
            <YesNo label="Est-il en danger maintenant ?" value={v.dangerNow} onChange={set('dangerNow')} />
            <YesNo label="Reste-t-il un besoin non traité ?" value={v.needsOpen} onChange={set('needsOpen')} />
            <YesNo label="Y a-t-il une contradiction importante, par exemple avec une enquête ?" value={v.contradiction} onChange={set('contradiction')} />
            <div className="field">
              <label htmlFor={ids.finding}>Constat sur toute la période</label>
              <select id={ids.finding} required value={v.finding ?? ''} onChange={(e) => set('finding')(e.target.value as Finding)}>
                <option value="">Choisir</option>
                {(Object.keys(FINDING_LABELS) as Finding[]).map((f) => (
                  <option key={f} value={f} disabled={f === 'ABSENCE' && (!met || v.workElsewhere)}>
                    {FINDING_LABELS[f]}
                  </option>
                ))}
              </select>
              {v.inPerson !== undefined && v.childInterviewed !== undefined && !met && <p className="help">Sans entretien en personne avec l’enfant, on ne peut pas dire qu’il ne travaille plus.</p>}
            </div>
            <Text label="École (facultatif)" value={v.schooling ?? ''} onChange={set('schooling')} />
            <Text label="Aide vraiment reçue (facultatif)" value={v.support ?? ''} onChange={set('support')} />
            <Text label="Prochaines étapes (facultatif)" value={v.nextSteps ?? ''} onChange={set('nextSteps')} />
          </>
        )}
        <Area label="Note (facultatif, sans récit détaillé)" value={v.note ?? ''} onChange={set('note')} optional />
        {note}
        <Actions onClose={onClose} busy={busy} label={planning ? 'Prévoir la visite' : 'Enregistrer la visite'} />
      </form>
    </Dialog>
  );
}
