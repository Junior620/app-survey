import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { useAsync, usePortal } from '../../data/portal';
import {
  COMPLETENESS_LABELS,
  effectiveEvaluation,
  eventLabel,
  FOLLOWUP_STATE_LABELS,
  HOUSEHOLD_SIGNAL_LABELS,
  nextStep,
  RESULT_LABELS,
  sexLabel,
  unresolvedLabel,
  zoneText,
  type EvaluationEntry,
  type ProtectionCaseDetail,
} from '../../domain/protection';
import { formatDate, formatDateTime, formatDayKey } from '../../lib/format';
import { Assign, Deadlines, Decision, DetailsPanel, Links, Questions, ReadOnlyDetails, Visits, ZonePanel } from './CasePanels';
import { CasePlan } from './CasePlan';
import { PriorityChip, ReasonCard, StatusChip } from './ProtectionBits';
import { useBackToList } from './ProtectionPage';
import type { OnCase } from './useSave';

/**
 * One child's case: the next step, « Pourquoi ce signal ? » (each reason with its fact, source, period,
 * age at the time, question and rule version), what is still unknown, the plan, the follow-up visits,
 * the human decision with its written reason, the place of the facts, the deadlines and the history.
 * Opening this page is logged.
 */
export function ProtectionCasePage() {
  const { id = '' } = useParams();
  // One state per case: a link to another case never shows the previous one.
  return <CasePage key={id} id={id} />;
}

function CasePage({ id }: { id: string }) {
  const { source } = usePortal();
  const loaded = useAsync(() => source.protectionCase(id), [source, id]);
  const [saved, setSaved] = useState<ProtectionCaseDetail | null | undefined>(undefined);
  // The forms start again after each change: the confirmation lives here.
  const [done, setDone] = useState<string | null>(null);
  const back = useBackToList();
  // Read once: the header rewrites the address (current campaign) before the case is loaded.
  const { hash } = useLocation();
  const [wantsPlan] = useState(hash === '#plan');
  const c = saved === undefined ? loaded.data : saved;

  const toPlan = () => {
    const plan = document.getElementById('plan');
    plan?.scrollIntoView({ block: 'start' });
    plan?.focus({ preventScroll: true });
  };
  const opened = !!loaded.data;
  useEffect(() => {
    if (!opened) return;
    if (wantsPlan) toPlan();
    else window.scrollTo(0, 0);
  }, [opened, wantsPlan]);
  // Confirming a case opens the proposed measures at once.
  const status = c?.status;
  const justConfirmed = status === 'CONFIRME' && !!loaded.data && loaded.data.status !== 'CONFIRME';
  useEffect(() => {
    if (justConfirmed) toPlan();
  }, [justConfirmed]);

  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setDone(null), 6000);
    return () => clearTimeout(timer);
  }, [done]);

  return (
    <div className="canvas">
      <div className="page">
        <p className="crumbs">
          <Link to={back}>Protection de l'enfant</Link>
          <span aria-hidden="true">›</span>
          <span>{c?.childRef ?? 'Dossier'}</span>
        </p>
        {saved === null ? (
          <div className="notice ok" role="status">
            <span>
              Votre signalement est enregistré. Le dossier est maintenant suivi par le circuit de protection spécialisée et vous ne pouvez plus l’ouvrir. <Link to={back}>Revenir à la liste</Link>
            </span>
          </div>
        ) : loaded.error ? (
          <div className="notice error" role="alert">
            {loaded.error.message}
          </div>
        ) : !c ? (
          <p className="empty" role="status">
            Chargement du dossier…
          </p>
        ) : (
          <CaseBody
            c={c}
            onChange={(next, message) => {
              setSaved(next);
              setDone(message ?? null);
            }}
          />
        )}
        <p className="toast" role="status">
          {saved !== null && done}
        </p>
      </div>
    </div>
  );
}

function CaseBody({ c, onChange }: { c: ProtectionCaseDetail; onChange: OnCase }) {
  const latest = c.evaluations[0];
  const eff = latest ? effectiveEvaluation(latest) : null;
  // The forms of the side start again from the saved case after each change.
  const fresh = `${c.id}:${c.version}`;
  const readOnly = !c.may.qualify && !c.may.support && !c.may.close;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>
            {c.firstName ?? c.childRef} <span className="tag">{c.childRef}</span>
          </h1>
          <p className="sub">
            {[sexLabel(c.sex), c.ageAtHouseholdVisit != null ? `${c.ageAtHouseholdVisit} ans à l'enquête ménage` : null, c.siteName, c.secteurName].filter(Boolean).join(' · ')}
          </p>
          {(c.planterName || c.planterCode) && <p className="sub">Ménage du planteur {[c.planterName, c.planterCode].filter(Boolean).join(', ')}</p>}
        </div>
        <div className="head-tools">
          <StatusChip status={c.status} />
          <PriorityChip priority={c.priority} />
        </div>
      </div>

      {c.urgent && (
        <div className="notice error" role="note">
          <AlertTriangle className="icon" aria-hidden="true" />
          <span>
            <b>Danger signalé et pas encore maîtrisé.</b> Mettez l’enfant en sécurité et prévenez le référent protection sans attendre la confirmation du cas.
          </span>
        </div>
      )}
      {c.restricted && (
        <div className="notice warning" role="note">
          <span>
            <b>Accès restreint.</b> Seuls le circuit de protection spécialisée et la personne en charge peuvent ouvrir ce dossier.
          </span>
        </div>
      )}
      {c.review && (
        <div className="notice warning" role="note">
          Une enquête inquiétante est arrivée après la dernière décision. Le statut n’a pas changé tout seul : relisez les faits et décidez.
        </div>
      )}
      {c.followupState !== 'NORMAL' && (
        <div className="notice warning" role="note">
          <span>
            <b>{FOLLOWUP_STATE_LABELS[c.followupState]}.</b> {c.followupStateNote} Le cas reste ouvert.
          </span>
        </div>
      )}
      <p className="next-step">
        <b>Prochaine étape :</b> {nextStep(c)}
      </p>

      <dl className="facts case-facts">
        <div>
          <dt>Dernière décision</dt>
          <dd>
            {c.qualifiedAt ? formatDate(c.qualifiedAt) : 'Aucune'}
            {c.qualifiedBy && <span className="dd-sub">par {c.qualifiedBy}</span>}
            {c.confirmedAt && <span className="dd-sub">confirmé le {formatDate(c.confirmedAt)}</span>}
            {c.resolvedAt && <span className="dd-sub">résolu le {formatDate(c.resolvedAt)}</span>}
          </dd>
        </div>
        <div>
          <dt>Résultat de l’enquête</dt>
          <dd>
            {eff ? RESULT_LABELS[eff.resultatTravail] : '—'}
            {eff && <span className="dd-sub">évaluation {COMPLETENESS_LABELS[eff.completude].toLowerCase()}</span>}
          </dd>
        </div>
        <div>
          <dt>Zone des faits</dt>
          <dd>{zoneText(c.zones[0] ?? { name: null })}</dd>
        </div>
        <div>
          <dt>Suivi par</dt>
          <dd>
            {c.assigneeName ?? 'Personne'}
            {c.nextDue && (
              <span className="dd-sub">
                prochaine échéance {formatDayKey(c.nextDue)}
                {c.late && ', visite en retard'}
              </span>
            )}
          </dd>
        </div>
      </dl>

      <div className="case-cols">
        <div>
          {latest && eff && <WhyThisSignal entry={latest} />}
          <Links c={c} onChange={onChange} />
          <CasePlan c={c} onChange={onChange} />
          <Questions c={c} onChange={onChange} />
          <Visits c={c} onChange={onChange} />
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
                  <span className="num">{formatDateTime(e.at)}</span> : {eventLabel(e)}
                  {e.by ? ` (${e.by})` : ''}
                </li>
              ))}
            </ol>
          </section>
        </div>
        <div className="case-side">
          <Decision key={`d${fresh}`} c={c} onChange={onChange} />
          {c.may.support && <Assign key={`a${fresh}`} c={c} onChange={onChange} />}
          {!readOnly && <ZonePanel key={`z${fresh}`} c={c} onChange={onChange} />}
          <Deadlines c={c} />
          {readOnly ? <ReadOnlyDetails c={c} /> : <DetailsPanel key={`p${fresh}`} c={c} onChange={onChange} />}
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
        <h3>Action proposée par l’évaluation</h3>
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
