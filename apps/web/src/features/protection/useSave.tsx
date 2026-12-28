import { useState } from 'react';
import { usePortal } from '../../data/portal';
import type { CaseAction, ProtectionCaseDetail } from '../../domain/protection';

/** null: the case went to the specialised circuit and this account may no longer read it. done: what was saved, in words. */
export type OnCase = (c: ProtectionCaseDetail | null, done?: string) => void;

/** Saves one or several changes of a case in order and hands the updated case back; a refusal is shown by the form. */
export function useSave(c: ProtectionCaseDetail, onChange: OnCase) {
  const { source } = usePortal();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (actions: CaseAction | CaseAction[], ok: string) => {
    setBusy(true);
    setError(null);
    let current: ProtectionCaseDetail | null = c;
    try {
      // Each change carries the version left by the previous one.
      for (const action of [actions].flat()) {
        current = await source.protectionSave(c.id, current.version, action);
        if (!current) break;
      }
      onChange(current, ok);
      return true;
    } catch (e) {
      setError((e as Error).message);
      // What was saved before the refusal stays saved: show it.
      if (current && current !== c) onChange(current);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const note = error && (
    <p className="form-error" role="alert">
      {error}
    </p>
  );
  return { busy, save, note };
}
