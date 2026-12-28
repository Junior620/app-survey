import { useId, useState, type FormEvent } from 'react';
import { Dialog } from '../../components/Dialog';
import { useAsync, usePortal } from '../../data/portal';
import {
  isOpenConfirmed,
  isSpecialised,
  LEVEL_LABELS,
  MEASURE_STATUS_LABELS,
  NEXT_MEASURE_STATUS,
  POLICY,
  proposalsFor,
  SERVICE_LABELS,
  type CaseMeasure,
  type MeasureInput,
  type MeasureLevel,
  type MeasureStatus,
  type ProtectionCaseDetail,
  type ProtectionService,
  type RemediationProposal,
} from '../../domain/protection';
import { formatDate, formatDayKey, formatFcfa } from '../../lib/format';
import { useSave, type OnCase } from './useSave';

const LEVELS = Object.keys(LEVEL_LABELS) as MeasureLevel[];
const CHIP: Record<MeasureStatus, string> = { PLANIFIEE: 'wait', EN_COURS: 'info', BLOQUEE: 'danger', REALISEE: 'wait', VERIFIEE: 'ok', ECARTEE: '' };
type Editing = { measure: CaseMeasure } | { proposal: RemediationProposal; status: 'PLANIFIEE' | 'ECARTEE' } | { other: true };

const asInput = (p: RemediationProposal): MeasureInput => ({
  code: p.code,
  title: p.measure.action,
  reasons: p.reasons.map((r) => r.label),
  policyVersion: p.policyVersion,
  essential: p.measure.essentielle,
  objective: p.expectedOutcome,
});

/**
 * Individual plan: what a person chose, then what the catalogue proposes for the facts of this case,
 * with why. Nothing is ticked in advance, nothing is kept or refused without a person.
 */
export function CasePlan({ c, onChange }: { c: ProtectionCaseDetail; onChange: OnCase }) {
  const { source } = usePortal();
  const services = useAsync(() => source.protectionServices(), [source]);
  const [editing, setEditing] = useState<Editing | null>(null);
  const current = c.measures.filter((m) => m.cycle === c.cycle && m.status !== 'ECARTEE');
  const past = c.measures.filter((m) => !current.includes(m));
  const closed = ['RESOLU', 'NON_CONFIRME', 'CLOS'].includes(c.status);
  return (
    <section className="block" aria-labelledby="plan">
      <h2 id="plan" className="section-title" tabIndex={-1}>
        Plan de remédiation
      </h2>
      {current.length === 0 ? (
        <p className="muted">Aucune mesure choisie pour le moment.</p>
      ) : (
        <ul className="reason-list" aria-label="Mesures du plan">
          {current.map((m) => (
            <Measure key={m.id} m={m} today={c.today} onEdit={c.may.support && !closed && NEXT_MEASURE_STATUS[m.status].length ? () => setEditing({ measure: m }) : undefined} />
          ))}
        </ul>
      )}
      {c.planViews && (
        <p className="help">
          Avis de l’enfant le {formatDayKey(c.planViews.on)} : {c.planViews.child}
          {c.planViews.adult && ` Avis de l’adulte : ${c.planViews.adult}`}
        </p>
      )}
      {!closed && c.may.support && (
        <>
          <Proposals c={c} services={services.data ?? []} onChange={onChange} onEdit={setEditing} />
          {(isOpenConfirmed(c.status) || c.category === 'SOCIAL') && (
            <button type="button" className="button ghost" onClick={() => setEditing({ other: true })}>
              Ajouter une autre mesure
            </button>
          )}
        </>
      )}
      {past.length > 0 && (
        <details className="block">
          <summary>
            Mesures écartées ou d’un suivi précédent <span className="count">{past.length}</span>
          </summary>
          <ul className="reason-list">
            {past.map((m) => (
              <Measure key={m.id} m={m} today={c.today} />
            ))}
          </ul>
        </details>
      )}
      {editing && <MeasureDialog key={JSON.stringify(editing).length} c={c} editing={editing} services={services.data ?? []} onClose={() => setEditing(null)} onChange={onChange} />}
    </section>
  );
}

function Measure({ m, today, onEdit }: { m: CaseMeasure; today: string; onEdit?: () => void }) {
  const late = !!m.dueOn && m.dueOn < today && ['PLANIFIEE', 'EN_COURS', 'BLOQUEE'].includes(m.status);
  const facts: [string, string | null][] = [
    ['Responsable', m.ownerName],
    ['Échéance', m.dueOn && formatDayKey(m.dueOn)],
    ['Réalisée le', m.effectiveOn && formatDayKey(m.effectiveOn)],
    ['Pour qui', m.beneficiary],
    ['Partenaire', m.provider],
    ['Prochain contrôle', m.nextCheckOn && formatDayKey(m.nextCheckOn)],
    ['Coût prévu', m.costEstimated != null ? formatFcfa(m.costEstimated) : null],
    ['Coût réel', m.costActual != null ? formatFcfa(m.costActual) : null],
  ];
  return (
    <li className="reason">
      <div className="reason-head">
        <span className="tag num">{m.code === 'AUTRE' ? 'Autre' : m.code}</span>
        <span className={`chip ${CHIP[m.status]}`}>{MEASURE_STATUS_LABELS[m.status]}</span>
        {m.essential && <span className="chip">Essentielle</span>}
        {late && <span className="chip danger">En retard</span>}
        {onEdit && (
          <button type="button" className="button ghost small push" onClick={onEdit}>
            Mettre à jour<span className="sr-only"> : {m.title}</span>
          </button>
        )}
      </div>
      <p className="reason-fact">
        <b>{m.title}</b>
      </p>
      <dl className="reason-facts">
        {facts
          .filter(([k, v]) => v || k === 'Responsable' || k === 'Échéance')
          .map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v ?? 'À préciser'}</dd>
            </div>
          ))}
      </dl>
      {m.objective && <p className="measure-note">Contrôle attendu : {m.objective}</p>}
      {m.result && <p className="measure-note">Résultat constaté : {m.result}</p>}
      {m.status === 'BLOQUEE' && m.blockReason && <p className="measure-note">Ce qui bloque : {m.blockReason}</p>}
      {m.setAsideReason && <p className="measure-note">Écartée : {m.setAsideReason}</p>}
      {m.replacement && <p className="measure-note">Remplacée par : {m.replacement}</p>}
      <p className="sub">
        Ajoutée le {formatDate(m.createdAt)}
        {m.by ? ` par ${m.by}` : ''} · catalogue {m.policyVersion}
      </p>
    </li>
  );
}

function Proposals({ c, services, onChange, onEdit }: { c: ProtectionCaseDetail; services: ProtectionService[]; onChange: OnCase; onEdit: (e: Editing) => void }) {
  const [chosen, setChosen] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const proposals = proposalsFor(c, services);
  const picked = proposals.filter((p) => chosen.includes(p.code));
  const waiting = !isOpenConfirmed(c.status) && c.category !== 'SOCIAL';
  return (
    <div className="measures">
      <h3>Mesures proposées</h3>
      {waiting && <p className="help">Avant la confirmation du cas, seules les mesures de sécurité sont proposées. La mise en sécurité de l’enfant n’attend pas la décision.</p>}
      {POLICY.statut === 'PUBLISHED' ? (
        <p className="help">Ce sont des propositions : une personne choisit. Liste approuvée, version {POLICY.version}.</p>
      ) : (
        <p className="help warn">Liste non approuvée ({POLICY.version}), à faire approuver par écrit par les responsables locaux. Ce sont des propositions : une personne choisit.</p>
      )}
      {isSpecialised(c) && (
        <p className="help warn">
          Circuit spécialisé. Ne confrontez pas l’auteur présumé, ne prévenez pas la famille automatiquement et ne répétez pas les entretiens. Vérifiez d’abord qu’un adulte sûr peut être contacté.
        </p>
      )}
      {proposals.length === 0 && <p>Aucune proposition pour les faits connus. Répondez aux questions ouvertes plus bas pour en obtenir d’autres.</p>}
      {LEVELS.map((level) => {
        const items = proposals.filter((p) => p.measure.niveau === level);
        if (!items.length) return null;
        return (
          <fieldset key={level} className="checks measure-level">
            <legend>{LEVEL_LABELS[level]}</legend>
            {items.map((p) => (
              <Proposal
                key={p.code}
                p={p}
                checked={chosen.includes(p.code)}
                onToggle={() => setChosen((all) => (all.includes(p.code) ? all.filter((x) => x !== p.code) : [...all, p.code]))}
                onEdit={onEdit}
              />
            ))}
          </fieldset>
        );
      })}
      {proposals.length > 0 && (
        <div>
          <button type="button" className="button" disabled={!picked.length} onClick={() => setAdding(true)}>
            Ajouter au plan{picked.length > 1 ? ` (${picked.length} mesures)` : ''}
          </button>
        </div>
      )}
      {adding && (
        <AddDialog
          c={c}
          picked={picked}
          onClose={() => setAdding(false)}
          onChange={(d, done) => {
            setChosen([]);
            onChange(d, done);
          }}
        />
      )}
    </div>
  );
}

function Proposal({ p, checked, onToggle, onEdit }: { p: RemediationProposal; checked: boolean; onToggle: () => void; onEdit: (e: Editing) => void }) {
  const m = p.measure;
  return (
    <div className="measure">
      <label className="check top">
        <input type="checkbox" checked={checked} disabled={p.suspended} onChange={onToggle} />
        <span>
          {m.action}
          <span className="measure-delay">
            {p.code} · {p.proposedOwnerRole}
          </span>
        </span>
      </label>
      <div className="measure-text">
        {p.suspended && <p className="help warn">En attente : évaluez d’abord si le contact est sûr pour l’enfant.</p>}
        {p.renewed && <p className="sub">Déjà traitée ou écartée avant : proposée à nouveau à cause d’un fait plus récent.</p>}
        {p.serviceAvailable === false && (
          <p className="sub">
            <span className="chip wait">Partenaire à rechercher</span> {SERVICE_LABELS[m.service!]} : aucun service vérifié dans l’annuaire.
          </p>
        )}
        <details>
          <summary>
            Pourquoi cette action ?<span className="sr-only"> {m.action}</span>
          </summary>
          <p>Besoin : {m.besoin}.</p>
          <ul className="plain-list">
            {p.reasons.map((r) => (
              <li key={r.ref + r.label}>
                {r.label} <span className="muted">({r.origin}, {formatDate(r.on)})</span>
              </li>
            ))}
          </ul>
          {p.prerequisites.length > 0 && <p>À vérifier avant : {p.prerequisites.join(' ')}</p>}
          <p>Contrôle du résultat : {p.expectedOutcome}.</p>
          {m.avertissement && <p>{m.avertissement}</p>}
          <p className="sub">
            Source :{' '}
            {m.sources.map((s, i) => {
              const src = POLICY.sources[s]!;
              return (
                <span key={s}>
                  {i > 0 && ' ; '}
                  {src.url ? (
                    <a href={src.url} target="_blank" rel="noreferrer">
                      {src.titre}
                    </a>
                  ) : (
                    src.titre
                  )}
                </span>
              );
            })}
          </p>
        </details>
        <p className="measure-actions">
          <button type="button" className="link-button" disabled={p.suspended} onClick={() => onEdit({ proposal: p, status: 'PLANIFIEE' })}>
            Adapter<span className="sr-only"> : {m.action}</span>
          </button>
          <button type="button" className="link-button" onClick={() => onEdit({ proposal: p, status: 'ECARTEE' })}>
            Écarter avec motif<span className="sr-only"> : {m.action}</span>
          </button>
        </p>
      </div>
    </div>
  );
}

/** Several proposals at once: the same person in charge and the same due date, changed later one by one. */
function AddDialog({ c, picked, onClose, onChange }: { c: ProtectionCaseDetail; picked: RemediationProposal[]; onClose: () => void; onChange: OnCase }) {
  const { busy, save, note } = useSave(c, onChange);
  const [owner, setOwner] = useState({ ownerId: c.assigneeId ?? '', ownerName: '' });
  const [due, setDue] = useState('');
  const dueId = useId();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const actions = picked.map((p) => ({ type: 'measure' as const, id: null, data: { ...asInput(p), ...owner, dueOn: due, status: 'PLANIFIEE' as const } }));
    if (await save(actions, 'Mesures ajoutées au plan.')) onClose();
  };
  return (
    <Dialog title={picked.length > 1 ? `Ajouter ${picked.length} mesures au plan` : 'Ajouter la mesure au plan'} description="Vous pourrez changer le responsable, l’échéance et les autres détails pour chaque mesure." onClose={onClose}>
      <form className="dialog-form" onSubmit={submit}>
        <ul className="plain-list">
          {picked.map((p) => (
            <li key={p.code}>{p.measure.action}</li>
          ))}
        </ul>
        <Owner value={owner} onChange={setOwner} />
        <div className="field">
          <label htmlFor={dueId}>Échéance</label>
          <input id={dueId} type="date" required value={due} min={c.today} onChange={(e) => setDue(e.target.value)} />
        </div>
        {note}
        <Actions onClose={onClose} busy={busy} label="Ajouter au plan" />
      </form>
    </Dialog>
  );
}

function Owner({ value, onChange }: { value: { ownerId: string; ownerName: string }; onChange: (v: { ownerId: string; ownerName: string }) => void }) {
  const { source } = usePortal();
  const staff = useAsync(() => source.protectionStaff(), [source]);
  const ids = { who: useId(), name: useId() };
  const [other, setOther] = useState(!value.ownerId && !!value.ownerName);
  return (
    <>
      <div className="field">
        <label htmlFor={ids.who}>Responsable</label>
        <select
          id={ids.who}
          required
          value={other ? 'AUTRE' : value.ownerId}
          onChange={(e) => {
            setOther(e.target.value === 'AUTRE');
            onChange({ ownerId: e.target.value === 'AUTRE' ? '' : e.target.value, ownerName: '' });
          }}
        >
          <option value="">Choisir</option>
          {staff.data?.map((p) => (
            <option key={p.id} value={p.id}>
              {p.fullName}
            </option>
          ))}
          <option value="AUTRE">Une autre personne</option>
        </select>
      </div>
      {other && (
        <div className="field">
          <label htmlFor={ids.name}>Nom ou fonction de cette personne</label>
          <input id={ids.name} type="text" required maxLength={120} value={value.ownerName} onChange={(e) => onChange({ ownerId: '', ownerName: e.target.value })} />
        </div>
      )}
    </>
  );
}

export const Actions = ({ onClose, busy, label }: { onClose: () => void; busy: boolean; label: string }) => (
  <div className="dialog-actions">
    <button type="button" className="button ghost" onClick={onClose}>
      Annuler
    </button>
    <button type="submit" className="button" disabled={busy}>
      {label}
    </button>
  </div>
);

/** One measure: adapted before it enters the plan, updated, blocked, checked or set aside. */
function MeasureDialog({ c, editing, services, onClose, onChange }: { c: ProtectionCaseDetail; editing: Editing; services: ProtectionService[]; onClose: () => void; onChange: OnCase }) {
  const { busy, save, note } = useSave(c, onChange);
  const m = 'measure' in editing ? editing.measure : null;
  const p = 'proposal' in editing ? editing.proposal : null;
  const base: MeasureInput = p ? asInput(p) : 'other' in editing ? { code: 'AUTRE', policyVersion: POLICY.version } : {};
  const [status, setStatus] = useState<MeasureStatus>(m ? m.status : 'proposal' in editing ? editing.status : 'PLANIFIEE');
  const [v, setV] = useState({
    title: '',
    beneficiary: m?.beneficiary ?? '',
    objective: m?.objective ?? p?.expectedOutcome ?? '',
    provider: m?.provider ?? '',
    dueOn: m?.dueOn ?? '',
    nextCheckOn: m?.nextCheckOn ?? '',
    effectiveOn: m?.effectiveOn ?? '',
    costEstimated: m?.costEstimated?.toString() ?? '',
    costActual: m?.costActual?.toString() ?? '',
    result: m?.result ?? '',
    blockReason: m?.blockReason ?? '',
    setAsideReason: '',
    replacement: '',
  });
  const [owner, setOwner] = useState({ ownerId: m ? (m.ownerId ?? '') : (c.assigneeId ?? ''), ownerName: m && !m.ownerId ? (m.ownerName ?? '') : '' });
  const set = (k: keyof typeof v) => (value: string) => setV((old) => ({ ...old, [k]: value }));
  const id = useId();
  const kind = p?.measure.service ?? POLICY.mesures.find((x) => x.code === m?.code)?.service;
  const known = services.filter((s) => s.active && (!kind || s.kind === kind));
  const essential = m?.essential ?? p?.measure.essentielle ?? false;
  const aside = status === 'ECARTEE';
  const done = status === 'REALISEE' || status === 'VERIFIEE';
  const title = m?.title ?? p?.measure.action;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const data: MeasureInput = aside ? { ...base, status, setAsideReason: v.setAsideReason, replacement: v.replacement } : { ...base, ...v, ...owner, status };
    if (title) data.title = title;
    if (await save({ type: 'measure', id: m?.id ?? null, data }, aside ? 'Mesure écartée.' : 'Mesure enregistrée.')) onClose();
  };
  return (
    <Dialog title={aside && p ? 'Écarter cette mesure' : m ? 'Mettre à jour la mesure' : p ? 'Adapter la mesure' : 'Ajouter une autre mesure'} description={title} onClose={onClose} wide>
      <form className="dialog-form" onSubmit={submit}>
        {m && (
          <div className="field">
            <label htmlFor={`${id}-s`}>Où en est la mesure ?</label>
            <select id={`${id}-s`} value={status} onChange={(e) => setStatus(e.target.value as MeasureStatus)}>
              {NEXT_MEASURE_STATUS[m.status].map((s) => (
                <option key={s} value={s}>
                  {MEASURE_STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </div>
        )}
        {aside ? (
          <>
            <Area label="Pourquoi écarter cette mesure ?" value={v.setAsideReason} onChange={set('setAsideReason')} />
            {essential && <Area label="Cette action est essentielle. Quelle solution sûre la remplace ?" value={v.replacement} onChange={set('replacement')} />}
          </>
        ) : (
          <>
            {!title && <Text label="Mesure" value={v.title} onChange={set('title')} required minLength={5} />}
            {status === 'BLOQUEE' && <Area label="Qu’est-ce qui bloque ?" value={v.blockReason} onChange={set('blockReason')} />}
            {done && <Text label="Date où l’action a vraiment eu lieu" type="date" value={v.effectiveOn} max={c.today} onChange={set('effectiveOn')} required />}
            {done && <Area label={status === 'VERIFIEE' ? 'Résultat constaté pour l’enfant' : 'Résultat constaté (facultatif)'} value={v.result} onChange={set('result')} optional={status !== 'VERIFIEE'} />}
            <Owner value={owner} onChange={setOwner} />
            <div className="field-row">
              <Text label="Échéance" type="date" value={v.dueOn} onChange={set('dueOn')} required />
              <Text label="Prochain contrôle (facultatif)" type="date" value={v.nextCheckOn} onChange={set('nextCheckOn')} />
            </div>
            <Text label="Résultat attendu, que l’on peut observer" value={v.objective} onChange={set('objective')} />
            <div className="field-row">
              <Text label="Pour qui (facultatif)" value={v.beneficiary} onChange={set('beneficiary')} />
              <Text label="Service ou partenaire (facultatif)" value={v.provider} onChange={set('provider')} list={known.map((s) => s.name)} />
            </div>
            <div className="field-row">
              <Text label="Coût prévu, FCFA (vide si inconnu)" type="number" value={v.costEstimated} onChange={set('costEstimated')} />
              <Text label="Coût réel, FCFA (vide si inconnu)" type="number" value={v.costActual} onChange={set('costActual')} />
            </div>
          </>
        )}
        {note}
        <Actions onClose={onClose} busy={busy} label={aside ? 'Écarter la mesure' : m ? 'Enregistrer' : 'Ajouter au plan'} />
      </form>
    </Dialog>
  );
}

export function Text({ label, value, onChange, type = 'text', list, ...rest }: { label: string; value: string; onChange: (v: string) => void; type?: string; list?: string[]; required?: boolean; minLength?: number; max?: string; min?: string }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} type={type} value={value} onChange={(e) => onChange(e.target.value)} min={type === 'number' ? 0 : undefined} list={list?.length ? `${id}-l` : undefined} {...rest} />
      {!!list?.length && (
        <datalist id={`${id}-l`}>
          {list.map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
      )}
    </div>
  );
}

/** Free text; ten characters at least unless optional, as the server asks. */
export function Area({ label, value, onChange, optional }: { label: string; value: string; onChange: (v: string) => void; optional?: boolean }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <textarea id={id} rows={3} value={value} required={!optional} minLength={optional ? undefined : 10} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}
