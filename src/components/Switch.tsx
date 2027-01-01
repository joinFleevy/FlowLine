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
      className={`relative inline-flex h-6 w-10 shrink-0 items-center rounded-full border transition-all duration-150 cursor-pointer ${
        checked
          ? 'bg-gradient-to-b from-[#34D399] to-[#10B981] border-white/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.42),0_2px_10px_-2px_rgba(16,185,129,0.5)]'
          : 'bg-white/[0.12] border-white/[0.14] shadow-[inset_0_1px_2px_rgba(0,0,0,0.3)]'
      }`}
    >
      <span
        className={`inline-block h-[18px] w-[18px] rounded-full bg-white shadow-[0_1px_4px_rgba(0,0,0,0.45)] transition-transform duration-150 ${
          checked ? 'translate-x-[18px]' : 'translate-x-[2px]'
        }`}
      />
    </button>
  );
}
