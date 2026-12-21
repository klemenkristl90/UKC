// Round avatar of a person: built-in preset (drawn in code), uploaded picture or initials as the fallback.
import { avatarPreset } from '@/domain/accounts';
import type { Person } from '@/domain/types';

export const initialsOf = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((s) => s[0]).join('').toUpperCase();

type AvatarPerson = Pick<Person, 'displayName' | 'avatar'>;

/** `size` in px. Decorative by default (the name is next to it); pass `label` when it stands alone. */
export function Avatar({ person, size = 36, label }: { person: AvatarPerson; size?: number; label?: string }) {
  const a = person.avatar;
  const style = { width: size, height: size, fontSize: Math.round(size * 0.38) };
  const a11y = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true as const };
  if (a?.kind === 'upload') {
    return <span className="avatar" style={style} {...a11y}><img src={a.dataUrl} alt="" width={size} height={size} /></span>;
  }
  const preset = a?.kind === 'preset' ? avatarPreset(a.id) : undefined;
  if (preset) {
    return <span className="avatar avatar-preset" style={{ ...style, background: preset.bg, color: preset.fg, fontSize: Math.round(size * 0.5) }} {...a11y}>{preset.symbol}</span>;
  }
  return <span className="avatar" style={style} {...a11y}>{initialsOf(person.displayName)}</span>;
}
