import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { Dialog } from '../../components/Dialog';
import { useAsync, usePortal } from '../../data/portal';
import { IDENTITY_LABELS, livesWithLabel, schoolingLabel, sexLabel, type IdentityCheck } from '../../domain/protection';
import { formatDate } from '../../lib/format';
import { mayProtect } from '../../security/sensitiveKeys';

/**
 * Children the engine could not tie to exactly one active member of the household roster. No
 * evaluation and no case exist for them (never a made-up child) until a person checks. The row says
 * who to look for: planter of the household, child, age, schooling. Unknown stays « — ».
 * Opening this page is logged (migration 029).
 */
export function ProtectionIdentitiesPage() {
  const { source, session } = usePortal();
  const canResolve = !!session && mayProtect(session.profile);
  const list = useAsync(() => source.protectionIdentities(), [source]);
  const [resolving, setResolving] = useState<IdentityCheck | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const noteId = useId();

  const resolve = async () => {
    if (!resolving) return;
    try {
      await source.protectionResolveIdentity(resolving.id, note);
      setResolving(null);
      setNote('');
      list.reload();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="canvas">
      <div className="page">
        <p className="crumbs">
          <Link to="/protection">Protection de l'enfant</Link>
          <span aria-hidden="true">›</span>
          <span>Identités à vérifier</span>
        </p>
        <div className="page-head">
          <div>
            <h1>Identités à vérifier</h1>
            <p className="sub">Aucune évaluation n'est faite pour ces enfants tant que leur identité dans le ménage n'est pas vérifiée.</p>
          </div>
        </div>
        {list.error ? (
          <div className="notice error" role="alert">
            {list.error.message}
          </div>
        ) : !list.data ? (
          <p className="empty" role="status">
            Chargement…
          </p>
        ) : (
          <section className="panel">
            <div className="table-wrap panel-table">
              <table className="stack cases">
                <caption className="sr-only">Vérifications d'identité</caption>
                <thead>
                  <tr>
                    <th scope="col">Parent (planteur)</th>
                    <th scope="col">Enfant</th>
                    <th scope="col">Âge</th>
                    <th scope="col">Scolarité</th>
                    <th scope="col">Site et secteur</th>
                    <th scope="col">Ce qu'il faut vérifier</th>
                    <th scope="col">Enquête</th>
                    <th scope="col">Statut</th>
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {list.data.map((i) => (
                    <tr key={i.id}>
                      <td>
                        <b>{i.planterName ?? '—'}</b>
                        {i.planterCode && <div className="sub num">{i.planterCode}</div>}
                      </td>
                      <td>
                        <b>{i.childName ?? '—'}</b>
                        <div className="sub">{[sexLabel(i.sex), livesWithLabel(i.livesWith)].filter(Boolean).join(' · ')}</div>
                      </td>
                      <td className="num">{i.age != null ? `${i.age} ans` : <Unknown what="Âge" />}</td>
                      <td>{i.enrolled != null ? schoolingLabel(i) : <Unknown what="Scolarité" />}</td>
                      <td>
                        {i.siteName ?? '—'}
                        {i.secteurName && <div className="sub">{i.secteurName}</div>}
                      </td>
                      <td className="wrap">
                        {IDENTITY_LABELS[i.motif] ?? i.motif}
                        {i.status === 'A_VERIFIER' && i.evaluatedSince && <div className="sub">Enfant évalué depuis par une version corrigée de l'enquête : la vérification peut être résolue.</div>}
                        {i.resolution && <div className="sub">Résolu : {i.resolution}</div>}
                      </td>
                      <td className="num">
                        {formatDate(i.visitDate ?? i.createdAt)}
                        <div className="sub">{[i.agentName, `révision ${i.responseRevision}`].filter(Boolean).join(' · ')}</div>
                      </td>
                      <td>
                        <span className={`status ${i.status === 'A_VERIFIER' ? 'wait' : 'ok'}`}>{i.status === 'A_VERIFIER' ? 'À vérifier' : 'Résolue'}</span>
                        {i.resolvedAt && (
                          <div className="sub num">
                            le {formatDate(i.resolvedAt)}
                            {i.resolvedBy ? ` par ${i.resolvedBy}` : ''}
                          </div>
                        )}
                      </td>
                      <td className="actions">
                        {canResolve && i.status === 'A_VERIFIER' && (
                          <button type="button" className="button ghost small" onClick={() => setResolving(i)}>
                            Marquer résolue
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {list.data.length === 0 && (
                    <tr>
                      <td colSpan={9} className="empty">
                        Aucune identité à vérifier.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {list.data.length > 0 && (
              <div className="panel-foot">
                <span className="muted">
                  Le parent affiché est le planteur du ménage : il n'est pas toujours le père ou la mère. « — » : l'information n'a pas été demandée ou n'est pas arrivée. La consultation de cette page est
                  notée dans le journal.
                </span>
              </div>
            )}
          </section>
        )}
      </div>
      {resolving && (
        <Dialog
          title={resolving.childName ? `Identité vérifiée : ${resolving.childName}` : 'Marquer la vérification comme résolue'}
          description="Expliquez ce qui a été vérifié (par exemple : enfant ajouté à la liste du ménage, doublon retiré). L'enquête sera corrigée sur le téléphone si besoin."
          onClose={() => {
            setResolving(null);
            setError(null);
          }}
        >
          <form
            className="dialog-form"
            onSubmit={(e) => {
              e.preventDefault();
              void resolve();
            }}
          >
            <div className="field">
              <label htmlFor={noteId}>Ce qui a été vérifié</label>
              <textarea id={noteId} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <div className="dialog-actions">
              <button type="button" className="button ghost" onClick={() => setResolving(null)}>
                Annuler
              </button>
              <button type="submit" className="button">
                Enregistrer
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}

/** « — », with the name of the missing information on a phone, where the column titles are hidden. */
function Unknown({ what }: { what: string }) {
  return (
    <>
      —<span className="only-sm"> {what.toLowerCase()} non renseigné{what === 'Scolarité' ? 'e' : ''}</span>
    </>
  );
}
