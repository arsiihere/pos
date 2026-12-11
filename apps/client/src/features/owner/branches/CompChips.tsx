import { COMP_CATEGORIES, type CompCategory } from '@pos/domain';
import { Icon } from '../../../components/Icon';
import { fill } from '../../../i18n/en';
import { t, type MessageKey } from '../../../i18n';

// 01a v2.3 §5.2a (02b A-1, 02b §3.9): the reasons offered when an order taker comps a line, as a list of
// 1–10 labels of 1–30 characters. The list is replaced as a whole. "Other" is a label like the rest; that a
// reason called other always needs a note is the order screen's rule, not this form's.
const MAX_CHIPS = 10;
const MAX_LENGTH = 30;

// ⚠️ Changed by 08c v1.1 (01a row A-1, 01b B-1; 08 C9): each chip has a "Kind" (comp_category), index-aligned with
// the labels in `comp_reason_chip_kinds`. A row carries its label and its kind, so removing a chip removes its kind
// and an added chip starts as 'other'. The two arrays are always sent together (B-1's "chips + kinds" shape).
export interface ChipRow {
  label: string;
  kind: CompCategory;
}

// The A-1 order of the select: "Guest (free)", "Remake / quality", "Staff meal", "Owner meal", "Other".
const KIND_ORDER: readonly CompCategory[] = ['guest_comp', 'remake_quality', 'staff_meal', 'owner_meal', 'other'];
const KIND_LABEL: Record<CompCategory, MessageKey> = {
  guest_comp: 'branches.chips.kind.guest_comp',
  remake_quality: 'branches.chips.kind.remake_quality',
  staff_meal: 'branches.chips.kind.staff_meal',
  owner_meal: 'branches.chips.kind.owner_meal',
  other: 'branches.chips.kind.other',
};
const KNOWN = new Set<string>(COMP_CATEGORIES);

// The stored pair as rows; an unknown kind (one added later in the cloud) reads as 'other', as the hub does (A-1).
export function chipRows(chips: readonly string[], kinds: readonly string[]): ChipRow[] {
  return chips.map((label, i) => {
    const kind = kinds[i];
    return { label, kind: kind !== undefined && KNOWN.has(kind) ? (kind as CompCategory) : 'other' };
  });
}

export interface ChipsPatch {
  comp_reason_chips: string[];
  comp_reason_chip_kinds: CompCategory[];
}

// The chips and kinds as a PATCH value (labels trimmed), or null when neither changed; `error` is the text to show when
// a label or the count is out of range.
export function chipsPatch(rows: readonly ChipRow[], base: readonly ChipRow[]): { patch: ChipsPatch | null; error: string | null } {
  const trimmed = rows.map((r) => r.label.trim());
  if (trimmed.length < 1 || trimmed.length > MAX_CHIPS || trimmed.some((c) => c.length < 1 || c.length > MAX_LENGTH)) {
    return { patch: null, error: fill(t('branches.chips.range'), { max: String(MAX_LENGTH), n: String(MAX_CHIPS) }) };
  }
  const lower = trimmed.map((c) => c.toLowerCase());
  if (new Set(lower).size !== lower.length) return { patch: null, error: t('branches.chips.duplicate') };
  const kinds = rows.map((r) => r.kind);
  const same =
    JSON.stringify(trimmed) === JSON.stringify(base.map((r) => r.label)) && JSON.stringify(kinds) === JSON.stringify(base.map((r) => r.kind));
  return { patch: same ? null : { comp_reason_chips: trimmed, comp_reason_chip_kinds: kinds }, error: null };
}

export function CompChips({ chips, onChange, error }: { chips: ChipRow[]; onChange: (next: ChipRow[]) => void; error: string | undefined }) {
  return (
    <section className="pos-section pos-settings" data-group="comp-chips">
      <div className="pos-section__head">
        <h2>{t('branches.chips')}</h2>
        <p>{t('branches.chips_help')}</p>
      </div>
      <div className={`pos-stack${error !== undefined ? ' pos-field--error' : ''}`}>
        {chips.map((chip, i) => (
          <div key={i} className="pos-row">
            <input
              className="pos-input"
              name="comp_reason_chips"
              aria-label={fill(t('branches.chips.label_n'), { n: String(i + 1) })}
              value={chip.label}
              onChange={(e) => onChange(chips.map((c, j) => (j === i ? { ...c, label: e.target.value } : c)))}
            />
            <select
              className="pos-select"
              name="comp_reason_chip_kinds"
              aria-label={fill(t('branches.chips.kind_n'), { n: String(i + 1) })}
              value={chip.kind}
              onChange={(e) => onChange(chips.map((c, j) => (j === i ? { ...c, kind: e.target.value as CompCategory } : c)))}
            >
              {KIND_ORDER.map((kind) => (
                <option key={kind} value={kind}>
                  {t(KIND_LABEL[kind])}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="pos-btn"
              data-chip-remove=""
              aria-label={fill(t('branches.chips.remove_n'), { name: chip.label })}
              disabled={chips.length <= 1}
              onClick={() => onChange(chips.filter((_, j) => j !== i))}
            >
              <Icon name="x" />
            </button>
          </div>
        ))}
        {error !== undefined && <span className="pos-field__error">{error}</span>}
        <div className="pos-row">
          <button
            type="button"
            className="pos-btn"
            disabled={chips.length >= MAX_CHIPS}
            onClick={() => onChange([...chips, { label: '', kind: 'other' }])}
          >
            <Icon name="plus" />
            {t('branches.chips.add')}
          </button>
        </div>
      </div>
    </section>
  );
}
