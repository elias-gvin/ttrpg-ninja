import { features } from '../config';

const hint = `Keep voice, chat, dice and the board. Pause cameras${features.backup ? ' and the automatic backup of files' : ''}. Load music and shared screens on demand.`;

interface Props {
  action: 'join-data' | 'save-data' | 'settings-data';
  checked: boolean;
  disabled?: boolean;
  onChange(checked: boolean): void;
}

export function LowBandwidth({ action, checked, disabled, onChange }: Props) {
  return <label className="data-choice" title={hint}>
    <input type="checkbox" data-act={action} checked={checked} disabled={disabled}
      aria-label="Low bandwidth mode" aria-description={hint} onChange={e => onChange(e.target.checked)} />
    <span>Low bandwidth mode{action !== 'save-data' && <small className="dim">{hint}</small>}</span>
  </label>;
}
