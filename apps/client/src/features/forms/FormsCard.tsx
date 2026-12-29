import type { FormsData, SharedFormWire } from '@pos/events';
import { navigate } from '../../app/router';
import { Ico } from '../alerts/ui';
import { useForms } from './api';
import { formsHref, type From } from './FormsPage';
import { count, tf } from './words';
import './styles';

// 17 v0.4 C-25, C-26, §8.3 (pictures 82, 88 – 90): the forms on other pages: a card, and one row on Close the day. Each
// has its own read; nothing on the page waits for it.

const sums = (forms: readonly SharedFormWire[]) => ({ n: forms.length, missing: forms.reduce((n, f) => n + f.missing, 0), look: forms.reduce((n, f) => n + f.look, 0) });
export function summary(data: FormsData) {
  const of = (when: 'opening' | 'closing') => sums(data.forms.filter((f): f is SharedFormWire => f.kind === 'shared' && f.form.when === when));
  return { opening: of('opening'), closing: of('closing'), any: data.forms.filter((f) => f.kind === 'any').length };
}

export function FormsCard({ from }: { from: From }) {
  const [read] = useForms();
  if (read.k === 'loading') return null;
  const data = read.k === 'ready' ? read.data : null;
  if (read.k === 'ready' && (data === null || (data.forms.length === 0 && data.left_out === 0))) return null;
  const s = data === null ? null : summary(data);
  const closed = data?.state === 'closed';
  const line = (when: 'opening' | 'closing', x: { n: number; missing: number }) =>
    x.n > 0 && (
      <div data-forms-line={when}>
        {tf(when)}: <b className={x.missing > 0 ? 'kh-wrn' : 'kh-grn'}>{x.missing > 0 ? count('left', x.missing) : tf('all_filled_line')}</b>
      </div>
    );
  const late = closed && s !== null && s.closing.missing > 0;
  return (
    <section className="kh-card tf-card" data-forms-card="">
      <h2>{tf('title')}</h2>
      {read.k === 'error' && <b className="kh-wrn">{tf('not_checked')}</b>}
      {late && (
        <div className="kh-note" role="status">
          <b>{count('after_close', s.closing.missing)}</b>
        </div>
      )}
      {data !== null && data.left_out > 0 && <b className="kh-wrn">{tf('left_out')}</b>}
      {s !== null && (
        <div className="tf-card__b">
          <div>
            {!closed && line('opening', s.opening)}
            {!late && line('closing', s.closing)}
            {s.any > 0 && (
              <div data-forms-line="any">
                {tf('any')}: <b>{count('forms', s.any)}</b>
              </div>
            )}
          </div>
          <button type="button" className="btn btn--primary" onClick={() => navigate(formsHref(from))}>
            {tf('open')}
          </button>
        </div>
      )}
    </section>
  );
}

/** C-26: amber, numbers only; never red, and the Close button never knows of it */
export function ClosingFormsRow() {
  const [read] = useForms();
  if (read.k === 'loading') return null;
  const lines: string[] = [];
  if (read.k === 'error') lines.push(tf('not_checked'));
  else if (read.data !== null) {
    const { missing, look } = summary(read.data).closing;
    if (missing > 0) lines.push(count('row_missing', missing));
    if (look > 0) lines.push(count(missing > 0 ? 'look' : 'row_look', look));
    if (read.data.left_out > 0) lines.push(tf('left_out'));
  }
  if (lines.length === 0) return null;
  return (
    <div className="dk-check dk-check--warn" data-check-row="forms">
      <span className="dk-check__ic">
        <Ico name="warn" />
      </span>
      <div>
        {lines.map((x) => (
          <b key={x}>{x}</b>
        ))}
      </div>
      <button type="button" className="tk-btn" onClick={() => navigate(formsHref('day-close'))}>
        {tf('open')}
      </button>
    </div>
  );
}
