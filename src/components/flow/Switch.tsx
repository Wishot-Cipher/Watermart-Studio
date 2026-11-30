interface SwitchProps {
  checked: boolean
  label: string
  onChange: (checked: boolean) => void
}

export default function Switch({ checked, label, onChange }: SwitchProps) {
  return (
    <button
      type="button"
      className="studio-switch"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      onClick={() => onChange(!checked)}
    >
      <span aria-hidden="true" />
    </button>
  )
}
