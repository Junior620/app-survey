import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { Dialog } from '../../components/Dialog';
import { useAsync, usePortal } from '../../data/portal';
import { IDENTITY_LABELS, type IdentityCheck } from '../../domain/protection';
import { formatDate } from '../../lib/format';

/**
 * Children the engine could not tie to exactly one active member of the household roster. No
 * evaluation and no case exist for them (never a made-up child) until a person checks.
 */
export function ProtectionIdentitiesPage() {
  const { source } = usePortal();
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
              <table className="stack">
                <caption className="sr-only">Vérifications d'identité</caption>
                <thead>
                  <tr>
                    <th scope="col">Motif</th>
                    <th scope="col">Site</th>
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
                        {IDENTITY_LABELS[i.motif] ?? i.motif}
                        {i.resolution && <div className="sub">Résolu : {i.resolution}</div>}
                      </td>
                      <td>{i.siteName ?? '—'}</td>
                      <td className="num">
                        {formatDate(i.createdAt)}
                        <div className="sub">révision {i.responseRevision}</div>
                      </td>
                      <td>
                        <span className={`status ${i.status === 'A_VERIFIER' ? 'wait' : 'ok'}`}>{i.status === 'A_VERIFIER' ? 'À vérifier' : 'Résolue'}</span>
                      </td>
                      <td className="actions">
                        {i.status === 'A_VERIFIER' && (
                          <button type="button" className="button ghost small" onClick={() => setResolving(i)}>
                            Marquer résolue
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {list.data.length === 0 && (
                    <tr>
                      <td colSpan={5} className="empty">
                        Aucune identité à vérifier.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
      {resolving && (
        <Dialog
          title="Marquer la vérification comme résolue"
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
