import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { fill } from '../i18n/en';
import { t } from '../i18n';
import { Banner } from './Banner';
import { Icon } from './Icon';
import { StaleBanner } from './StaleBanner';

/** A row's save: true when it saved (or had nothing to save), false when it shows a problem. */
export type RowSave = () => Promise<boolean>;
export type RegisterRowSave = (branchId: string, save: RowSave | null) => void;

/**
 * ⚠️ 01c v1.8 ST-5 (QA28, QA27 #4): one Save per page. Each changed "At each branch" row registers its save here;
 * the page Save calls `saveAll` FIRST (one PUT per row, own version, branch_id order), then sends its own PATCH, and
 * leaves only when everything saved. A row that fails keeps its problem in the row and `saveAll` answers false.
 */
export function useRowSaves(): { register: RegisterRowSave; saveAll: () => Promise<boolean> } {
  const saves = useRef(new Map<string, RowSave>());
  const register = useCallback<RegisterRowSave>((branchId, save) => {
    if (save === null) saves.current.delete(branchId);
    else saves.current.set(branchId, save);
  }, []);
  const saveAll = useCallback(async () => {
    let ok = true;
    for (const id of [...saves.current.keys()].sort()) {
      const save = saves.current.get(id);
      if (save !== undefined && !(await save())) ok = false;
    }
    return ok;
  }, []);
  return { register, saveAll };
}

/** A row's side of `useRowSaves`: registered while the row has unsaved changes, always calling its latest save. */
export function useRowSave(register: RegisterRowSave, branchId: string, dirty: boolean, save: RowSave): void {
  const latest = useRef(save);
  latest.current = save;
  useEffect(() => {
    register(branchId, dirty ? () => latest.current() : null);
    return () => register(branchId, null);
  }, [register, branchId, dirty]);
}

// 01c "At each branch" row (Q15; kit .pos-brow): collapsed to the branch name and its state chips; the toggle
// shows the controls. ⚠️ 01c v1.8 ST-5: no Save of its own (the page Save saves it, `useRowSave`); a changed row
// shows an "Unsaved" chip. A stale answer (01c-B03), an error or a field problem (`problem`) shows inside this row
// only, and keeps the row open.
export function BranchRow({
  name,
  chips,
  dirty,
  busy = false,
  stale = false,
  error,
  problem = false,
  defaultOpen = false,
  onReload,
  children,
}: {
  name: string;
  chips: ReactNode;
  dirty: boolean;
  busy?: boolean;
  stale?: boolean;
  error?: string;
  /** a field inside the row shows a problem: the row opens */
  problem?: boolean;
  defaultOpen?: boolean;
  onReload: () => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = useId();
  const shown = open || stale || problem || error !== undefined;
  return (
    <div className={`pos-brow${dirty ? ' is-dirty' : ''}`} data-branch-row={name}>
      <div className="pos-brow__head">
        <div className="pos-brow__name">
          <strong>{name}</strong>
          <div className="pos-chips">{chips}</div>
        </div>
        {dirty && !stale && (
          <span className="pos-chip pos-chip--warn" data-unsaved="" aria-busy={busy ? true : undefined} aria-label={fill(t('brow.unsaved_for'), { branch: name })}>
            {t('brow.unsaved')}
          </span>
        )}
        <button
          type="button"
          className="pos-brow__toggle"
          aria-expanded={shown}
          aria-controls={shown ? bodyId : undefined}
          aria-label={name}
          onClick={() => setOpen(!shown)}
        >
          <Icon name="chevron" />
        </button>
      </div>
      {shown && (
        <div className="pos-brow__body" id={bodyId}>
          {stale && <StaleBanner row onReload={onReload} />}
          {error !== undefined && <Banner tone="danger" text={error} />}
          {children}
        </div>
      )}
    </div>
  );
}
