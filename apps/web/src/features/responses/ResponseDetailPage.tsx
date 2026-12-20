import { useId, useMemo, useState } from 'react';
import { ArrowLeft, Info, ShieldAlert } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { useScope } from '../../app/Shell';
import { scopeQuery } from '../../app/urlState';
import { useAsync, usePortal } from '../../data/portal';
import { STATUS_LABELS } from '../../domain/types';
import { formatDateTime, formatPercent } from '../../lib/format';
import { CATEGORY_LABELS, type SensitiveCategory } from '../../security/sensitiveKeys';
import { computeCompleteness } from '../../survey/completeness';
import { payloadTree, readResponse, type DisplayAnswer, type DisplayBlock } from '../../survey/responseReader';
import { knownVersions, questionnaireTitle, snapshotFor } from '../../survey/versionRegistry';

export function ResponseDetailPage() {
  const { id = '' } = useParams();
  const { source } = usePortal();
  const { scope } = useScope();
  const detail = useAsync(() => source.responseDetail(id), [source, id]);
  const [answeredOnly, setAnsweredOnly] = useState(false);
  const toggleId = useId();

  const view = useMemo(() => {
    if (!detail.data) return null;
    const { row, payload, maskedCategories } = detail.data;
    const definition = snapshotFor(row.templateKey, row.templateVersion);
    const emptied = Object.keys(payload).length === 0 && maskedCategories.length > 0;
    return {
      definition,
      emptied,
      read: readResponse(definition, payload),
      completeness: definition && !emptied ? computeCompleteness(definition, payloadTree(payload)) : null,
    };
  }, [detail.data]);

  const back = (
    <p className="crumbs">
      <ArrowLeft className="icon" style={{ width: 16, height: 16 }} aria-hidden="true" />
      <Link to={`/reponses${scopeQuery(scope)}`}>Réponses reçues</Link>
    </p>
  );
  if (detail.error)
    return (
      <div className="page">
        {back}
        <div className="notice error" role="alert">
          {detail.error.message}
        </div>
      </div>
    );
  if (!detail.data || !view)
    return (
      <div className="page" role="status">
        Chargement de la réponse…
      </div>
    );

  const { row, maskedCategories } = detail.data;
  const title = questionnaireTitle(row.templateKey);
  const known = knownVersions(row.templateKey);
  const c = view.completeness;
  const rate = c && c.required > 0 ? c.answered / c.required : null;
  const statusCls = row.status === 'submitted' ? 'ok' : row.status === 'in_progress' ? 'wait' : '';

  return (
    <div className="page" style={{ maxWidth: 1040 }}>
      {back}
      <div className="page-head">
        <div>
          <h1>{row.planterName ?? row.planterCode ?? 'Planteur non lié'}</h1>
          <p className="sub">
            {title} <span className="tag">v{row.templateVersion}</span>
            {row.planterName && row.planterCode ? ` · ${row.planterCode}` : !row.planterName && row.planterCode ? ' · nom masqué' : ''}
          </p>
        </div>
      </div>

      <dl className="facts">
        <div>
          <dt>Statut</dt>
          <dd>
            <span className={`status ${statusCls}`}>{STATUS_LABELS[row.status] ?? row.status}</span>
          </dd>
        </div>
        <div>
          <dt>Reçue sur le serveur</dt>
          <dd className="num">{formatDateTime(row.receivedAt)}</dd>
        </div>
        <div>
          <dt>Agent</dt>
          <dd>
            {row.agentName ?? '—'}
            <span className="dd-sub">{row.siteName}</span>
          </dd>
        </div>
        <div>
          <dt>Version</dt>
          <dd>{view.definition ? `v${row.templateVersion}, relue avec sa version` : `v${row.templateVersion} non disponible`}</dd>
        </div>
      </dl>

      <section className="complete" aria-labelledby="completude">
        <h2 id="completude" className="sr-only">
          Complétude
        </h2>
        {c ? (
          <>
            <span className="pct">{rate == null ? '—' : formatPercent(rate)}</span>
            <span className="track" role="img" aria-label={rate == null ? 'Aucune question requise' : `${formatPercent(rate)} des questions requises ont une réponse`}>
              <span style={{ width: `${Math.round((rate ?? 0) * 100)}%` }} />
            </span>
            <p className="note">
              Complétude : {c.answered} {c.answered > 1 ? 'réponses' : 'réponse'} sur {c.required} {c.required > 1 ? 'questions requises' : 'question requise'},
              actives et évaluables.
              {c.notEvaluable === 1 && ' 1 question ne peut pas être évaluée ici : elle n’est pas comptée.'}
              {c.notEvaluable > 1 && ` ${c.notEvaluable} questions ne peuvent pas être évaluées ici : elles ne sont pas comptées.`}
            </p>
            {c.missing.length > 0 && (
              <details>
                <summary>{c.missing.length > 1 ? `Voir les ${c.missing.length} réponses manquantes` : 'Voir la réponse manquante'}</summary>
                <ul>
                  {c.missing.map((m) => (
                    <li key={`${m.path}|${m.key}`}>
                      {m.label} <span className="muted mono">({m.path ? `${m.path} › ` : ''}{m.key})</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </>
        ) : (
          <p className="note" style={{ gridColumn: '1 / -1' }}>
            Complétude non calculée :{' '}
            {view.emptied ? 'le contenu de cette réponse est masqué pour votre profil.' : 'le portail ne connaît pas cette version du questionnaire.'}
          </p>
        )}
      </section>

      {maskedCategories.length > 0 && (
        <div className="notice warning" role="note">
          <ShieldAlert className="icon" aria-hidden="true" />
          <span>
            Masqué pour votre profil : {maskedCategories.map((k) => CATEGORY_LABELS[k as SensitiveCategory] ?? k).join(', ')}. Les photos et les signatures ne sont jamais
            affichées dans le portail.
          </span>
        </div>
      )}
      {!view.definition && (
        <div className="notice warning" role="note">
          <Info className="icon" aria-hidden="true" />
          <span>
            Version {row.templateVersion} non disponible dans le portail
            {known.length > 0 ? ` (versions connues : ${known.map((v) => `v${v}`).join(', ')})` : ''} : affichage brut par clé. La réponse n'est jamais relue avec une
            autre version.
          </span>
        </div>
      )}

      {!view.emptied && (
        <section aria-labelledby="reponses">
          <div className="answers-head">
            <h2 id="reponses">Réponses</h2>
            <label className="switch" htmlFor={toggleId}>
              <input id={toggleId} type="checkbox" checked={answeredOnly} onChange={(e) => setAnsweredOnly(e.target.checked)} />
              Masquer les questions sans réponse
            </label>
          </div>
          {view.read.kind === 'raw' ? (
            <AnswerList answers={view.read.answers} answeredOnly={answeredOnly} showPath />
          ) : (
            <>
              {view.read.blocks.map((b) => (
                <Block key={b.id} block={b} level={3} answeredOnly={answeredOnly} />
              ))}
              {view.read.extra.length > 0 && (
                <div className="section">
                  <h3>Réponses hors du questionnaire v{row.templateVersion}</h3>
                  <AnswerList answers={view.read.extra} answeredOnly={answeredOnly} showPath />
                </div>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}

function hasContent(block: DisplayBlock, answeredOnly: boolean): boolean {
  if (!answeredOnly) return true;
  return block.answers.some((a) => a.answered) || block.children.some((c) => hasContent(c, true));
}

function Block({ block, level, answeredOnly }: { block: DisplayBlock; level: number; answeredOnly: boolean }) {
  if (!hasContent(block, answeredOnly)) return null;
  const Heading = (level <= 3 ? 'h3' : level === 4 ? 'h4' : 'h5') as 'h3';
  return (
    <div className={level <= 3 ? 'section' : 'block'}>
      <div className="row-head">
        <Heading>{block.title}</Heading>
        {block.row && <span className="rowid mono">rowId {block.row.rowId}</span>}
        {block.row && !block.row.active && <span className="chip">Ligne inactive, non comptée</span>}
      </div>
      <AnswerList answers={block.answers} answeredOnly={answeredOnly} />
      {block.children.map((c) => (
        <Block key={c.id} block={c} level={level + 1} answeredOnly={answeredOnly} />
      ))}
    </div>
  );
}

function AnswerList({ answers, answeredOnly, showPath = false }: { answers: DisplayAnswer[]; answeredOnly: boolean; showPath?: boolean }) {
  const shown = answeredOnly ? answers.filter((a) => a.answered) : answers;
  if (shown.length === 0) return null;
  return (
    <dl style={{ margin: 0 }}>
      {shown.map((a) => (
        <div key={`${a.path}|${a.key}`} className={`qa${a.active ? '' : ' inactive'}`}>
          <dt>
            <div className="q">{a.label}</div>
            <div className="key">
              {showPath && a.path ? `${a.path} › ` : ''}
              {a.key}
            </div>
          </dt>
          <dd>
            {a.masked ? <span className="chip wait">{a.display}</span> : a.answered ? a.display : <span className="none">{a.display}</span>}
            {a.special && (
              <>
                {' '}
                <span className="chip">Valeur spéciale</span>
              </>
            )}
            {!a.active && (
              <div>
                <span className="chip">Question inactive</span>
              </div>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
