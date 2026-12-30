import type { ReactNode } from 'react';
import { CloseX } from '../../../alerts/ui';
import { useShell } from '../../shell/hooks';

// ⚠️ 02a v1.1.16 §8 (DN-23 – DN-27; frames SheetMore, MovePick, JoinPick, GiveTable, CleanWarn): one sheet drawn in place
// of the table sheet, as Quick add is (the floor stays behind it): the big code, the title and its sub-line, close; the
// body; the footer with the one primary button. `frame` names the frame (`data-frame`), for the e2e flows.

export interface SheetFrameProps {
  frame: 'SheetMore' | 'MovePick' | 'JoinPick' | 'GiveTable' | 'CleanWarn' | 'Phones';
  /** the table chip ("G5", "F1 + F2") */
  code: string;
  title: string;
  sub?: string | null;
  onClose(): void;
  children: ReactNode;
  foot?: ReactNode;
}

export function SheetFrame({ frame, code, title, sub, onClose, children, foot }: SheetFrameProps) {
  const { phone, portrait } = useShell();
  const scrim = phone || portrait ? 'scrim scrim--sheet scrim--route' : 'scrim scrim--side scrim--route';
  return (
    <div className={scrim}>
      <section
        className="tv dn-sh"
        role="dialog"
        aria-modal="true"
        data-route-sheet=""
        data-frame={frame}
        aria-label={title}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        <div className="dn-sh__h">
          <span className="dn-code dn-code--xl" dir="ltr">
            {code}
          </span>
          <div className="dn-sh__t">
            <b>{title}</b>
            {sub !== undefined && sub !== null && sub !== '' && <small>{sub}</small>}
          </div>
          <CloseX onClose={onClose} />
        </div>
        <div className="dn-sh__b">{children}</div>
        {foot !== undefined && <div className="dn-sh__f">{foot}</div>}
      </section>
    </div>
  );
}
