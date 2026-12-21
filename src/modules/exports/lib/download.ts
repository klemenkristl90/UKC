// Saving and copying, written for the worst case: the preview sandbox blocks downloads and
// may block the clipboard. Nothing here throws; every call returns a message for the user.

export interface ActionResult { ok: boolean; message: string }

/** True when the page runs in a sandboxed or embedded frame, where downloads are usually blocked. */
export function isEmbedded(): boolean {
  try {
    // A file opened straight from disk also has the origin 'null', but downloads work there.
    return window.self !== window.top || (window.origin === 'null' && window.location.protocol !== 'file:');
  } catch {
    return true;
  }
}

function sizeLabel(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : `${String(Math.round(bytes / 102.4) / 10).replace('.', ',')} kB`;
}

export function downloadFile(data: Uint8Array | string, fileName: string, mime: string): ActionResult {
  try {
    const blob = new Blob([data as BlobPart], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    if (isEmbedded()) {
      return {
        ok: false,
        message: `Datoteka »${fileName}« (${sizeLabel(blob.size)}) je pripravljena, vendar ta predogled teče v peskovniku, ki prenose običajno blokira. ` +
          'Če se ni shranila, odpri aplikacijo v običajnem brskalniku ali uporabi predogled in gumb Kopiraj spodaj.',
      };
    }
    return { ok: true, message: `Prenos se je začel: »${fileName}« (${sizeLabel(blob.size)}).` };
  } catch (e) {
    return {
      ok: false,
      message: `Prenos ni uspel (${e instanceof Error ? e.message : 'neznana napaka'}). Brskalnik ali peskovnik predogleda ga je zavrnil; uporabi predogled in gumb Kopiraj.`,
    };
  }
}

export async function copyText(text: string, what: string): Promise<ActionResult> {
  try {
    await navigator.clipboard.writeText(text);
    return { ok: true, message: `Kopirano v odložišče: ${what}.` };
  } catch {
    // Older browsers and sandboxed frames: try the selection-based way.
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const done = document.execCommand('copy');
      ta.remove();
      if (done) return { ok: true, message: `Kopirano v odložišče: ${what}.` };
    } catch { /* fall through to the message */ }
    return { ok: false, message: 'Kopiranje v odložišče ni dovoljeno v tem oknu. Označi besedilo v polju spodaj in ga kopiraj ročno (Ctrl+C).' };
  }
}
