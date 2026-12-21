// Theme and language controls: two small buttons for the header, and a full block for the profile page.
import { setPrefs, usePrefs, type Theme } from './prefs';

const NEXT: Record<Theme, Theme> = { auto: 'light', light: 'dark', dark: 'auto' };
const ICON: Record<Theme, string> = { auto: '◐', light: '☀', dark: '☾' };
const NAME: Record<Theme, string> = { auto: 'Samodejno', light: 'Svetla', dark: 'Temna' };

export function PrefsButtons() {
  const { theme, lang } = usePrefs();
  return (
    <span className="prefs-buttons">
      <button type="button" className="prefs-btn" onClick={() => setPrefs({ theme: NEXT[theme] })} title={`Tema: ${NAME[theme]}`} aria-label="Preklopi temo">{ICON[theme]}</button>
      <button type="button" className="prefs-btn prefs-lang lang-btn" onClick={() => setPrefs({ lang: lang === 'sl' ? 'en' : 'sl' })} aria-label={lang === 'sl' ? 'Language: English' : 'Jezik: slovenščina'} title={lang === 'sl' ? 'English' : 'Slovenščina'}>{lang === 'sl' ? 'EN' : 'SL'}</button>
    </span>
  );
}

export function PrefsPanel() {
  const { theme, lang } = usePrefs();
  return (
    <div className="panel">
      <h3>Videz in jezik</h3>
      <div className="row prefs-row">
        <div className="seg" role="group" aria-label="Tema">
          {(['auto', 'light', 'dark'] as Theme[]).map((t) => <button key={t} type="button" className={t === theme ? 'active' : ''} aria-pressed={t === theme} onClick={() => setPrefs({ theme: t })}>{ICON[t]} {NAME[t]}</button>)}
        </div>
        <div className="seg" role="group" aria-label="Jezik">
          <button type="button" className={lang === 'sl' ? 'active' : ''} aria-pressed={lang === 'sl'} onClick={() => setPrefs({ lang: 'sl' })}>Slovenščina</button>
          <button type="button" className={lang === 'en' ? 'active' : ''} aria-pressed={lang === 'en'} onClick={() => setPrefs({ lang: 'en' })}>English</button>
        </div>
      </div>
    </div>
  );
}
