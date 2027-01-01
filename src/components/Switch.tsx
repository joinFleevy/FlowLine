interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
}

export function Switch({ checked, onChange, label }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-10 shrink-0 items-center rounded-full border transition-[background-color,border-color,box-shadow] duration-200 ease-[var(--ease-apple-fluid)] cursor-pointer ${
        checked ? 'glass-switch-on' : 'glass-switch-off'
      }`}
    >
      <span
        className={`inline-block h-[18px] w-[18px] rounded-full bg-white shadow-[0_1px_4px_rgba(15,23,42,0.3)] transition-transform duration-300 ease-[var(--ease-apple-spring)] ${
          checked ? 'translate-x-[18px]' : 'translate-x-[2px]'
        }`}
      />
    </button>
  );
}
