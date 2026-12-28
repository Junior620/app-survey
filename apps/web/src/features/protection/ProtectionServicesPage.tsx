import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { Dialog } from '../../components/Dialog';
import { useAsync, usePortal } from '../../data/portal';
import { SERVICE_LABELS, type ProtectionService, type ServiceInput, type ServiceKind } from '../../domain/protection';
import { doualaDay, formatDayKey } from '../../lib/format';
import { mayProtect } from '../../security/sensitiveKeys';
import { Actions, Text } from './CasePlan';

/** Services a person has really checked. Without one, a proposal says « Partenaire à rechercher ». */
export function ProtectionServicesPage() {
  const { source, session } = usePortal();
  const canEdit = !!session && mayProtect(session.profile);
  const loaded = useAsync(() => source.protectionServices(), [source]);
  const [saved, setSaved] = useState<ProtectionService[] | null>(null);
  const [editing, setEditing] = useState<ProtectionService | 'new' | null>(null);
  const list = saved ?? loaded.data;
  return (
    <div className="canvas">
      <div className="page">
        <p className="crumbs">
          <Link to="/protection">Protection de l'enfant</Link>
          <span aria-hidden="true">›</span>
          <span>Annuaire des services</span>
        </p>
        <div className="page-head">
          <div>
            <h1>Annuaire des services vérifiés</h1>
            {canEdit && <p className="sub">N’inscrivez un service que si vous avez vérifié qu’il existe et qu’il peut recevoir un enfant.</p>}
          </div>
          {canEdit && (
            <button type="button" className="button" onClick={() => setEditing('new')}>
              Ajouter un service
            </button>
          )}
        </div>
        {loaded.error ? (
          <div className="notice error" role="alert">
            {loaded.error.message}
          </div>
        ) : !list ? (
          <p className="empty" role="status">
            Chargement…
          </p>
        ) : (
          <section className="panel">
            <div className="table-wrap panel-table">
              <table className="stack">
                <caption className="sr-only">Services vérifiés</caption>
                <thead>
                  <tr>
                    <th scope="col">Service</th>
                    <th scope="col">Type</th>
                    <th scope="col">Zone couverte</th>
                    <th scope="col">Contact</th>
                    <th scope="col">Vérifié le</th>
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <b>{s.name}</b>
                        {!s.active && <div className="sub">N’est plus proposé</div>}
                      </td>
                      <td>{SERVICE_LABELS[s.kind]}</td>
                      <td>{s.area ?? '—'}</td>
                      <td>{s.contact ?? '—'}</td>
                      <td className="num">
                        {formatDayKey(s.checkedOn)}
                        {s.checkedBy && <div className="sub">par {s.checkedBy}</div>}
                      </td>
                      <td className="actions">
                        {canEdit && (
                          <button type="button" className="button ghost small" onClick={() => setEditing(s)}>
                            Modifier<span className="sr-only"> {s.name}</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {list.length === 0 && (
                    <tr>
                      <td colSpan={6} className="empty">
                        Aucun service vérifié. Les mesures qui en ont besoin affichent « Partenaire à rechercher ».
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}
        {editing && (
          <ServiceDialog
            service={editing === 'new' ? null : editing}
            onClose={() => setEditing(null)}
            onSaved={(l) => {
              setSaved(l);
              setEditing(null);
            }}
          />
        )}
      </div>
    </div>
  );
}

function ServiceDialog({ service, onClose, onSaved }: { service: ProtectionService | null; onClose: () => void; onSaved: (l: ProtectionService[]) => void }) {
  const { source } = usePortal();
  const today = doualaDay(new Date());
  const [v, setV] = useState<Omit<ServiceInput, 'kind'> & { kind: ServiceKind | '' }>({
    kind: service?.kind ?? '', name: service?.name ?? '', area: service?.area ?? '', contact: service?.contact ?? '', checkedOn: service?.checkedOn ?? today, active: service?.active ?? true,
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = useId();
  const set = (k: 'name' | 'area' | 'contact' | 'checkedOn') => (value: string) => setV((o) => ({ ...o, [k]: value }));
  return (
    <Dialog title={service ? 'Modifier le service' : 'Ajouter un service'} onClose={onClose}>
      <form
        className="dialog-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!v.kind) return;
          setBusy(true);
          try {
            onSaved(await source.protectionSaveService(service?.id ?? null, { ...v, kind: v.kind }));
          } catch (err) {
            setError((err as Error).message);
            setBusy(false);
          }
        }}
      >
        <div className="field">
          <label htmlFor={id}>Type</label>
          <select id={id} required value={v.kind} onChange={(e) => setV((o) => ({ ...o, kind: e.target.value as ServiceKind }))}>
            <option value="">Choisir</option>
            {(Object.keys(SERVICE_LABELS) as ServiceKind[]).map((k) => (
              <option key={k} value={k}>
                {SERVICE_LABELS[k]}
              </option>
            ))}
          </select>
        </div>
        <Text label="Nom du service" value={v.name} onChange={set('name')} required minLength={3} />
        <Text label="Zone couverte (facultatif)" value={v.area} onChange={set('area')} />
        <Text label="Contact du service (facultatif)" value={v.contact} onChange={set('contact')} />
        <Text label="Vérifié le" type="date" value={v.checkedOn} max={today} onChange={set('checkedOn')} required />
        {service && (
          <label className="check">
            <input type="checkbox" checked={v.active} onChange={(e) => setV((o) => ({ ...o, active: e.target.checked }))} />
            Toujours disponible
          </label>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <Actions onClose={onClose} busy={busy} label="Enregistrer" />
      </form>
    </Dialog>
  );
}
