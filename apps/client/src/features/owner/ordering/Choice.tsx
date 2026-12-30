import '../../../../../../packages/ui-kit/components/purchase-15.css';

// 15 v0.3 S-7, picture 55: two or three answers side by side, one of them chosen; two stand under each other on a phone.
export function Choice<V extends string>({
  label,
  options,
  value,
  disabled = false,
  onChange,
}: {
  label: string;
  options: readonly { value: V; label: string }[];
  value: V;
  disabled?: boolean;
  onChange: (value: V) => void;
}) {
  return (
    <div className={`po-choice${options.length === 2 ? ' is-two' : ''}`} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" className="po-choice__o" aria-pressed={o.value === value} disabled={disabled} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
