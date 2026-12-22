// Welcome cards for the employees: one personal (with the temporary password) and one general (no passwords) for a group chat.
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
interface Card { name: string; email: string; password: string; placeholder: boolean }

const CSS = `*{box-sizing:border-box}body{margin:0;background:#eef3f8;font:16px/1.5 system-ui,sans-serif;color:#14263a;display:flex;justify-content:center;padding:20px}
.card{max-width:420px;width:100%;background:#fff;border-radius:18px;overflow:hidden;box-shadow:0 6px 24px #0b2a4a22}
.top{background:#00599c;color:#fff;padding:22px 24px}.top h1{margin:0 0 4px;font-size:22px}.top p{margin:0;opacity:.9}
.body{padding:20px 24px}.row{margin:0 0 14px}.row b{display:block;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:#5a7089}
.row span,.row code{font-size:18px;word-break:break-all}.row code{background:#eef3f8;border-radius:8px;padding:4px 10px;display:inline-block;letter-spacing:.04em}
a.btn{display:block;text-align:center;background:#00599c;color:#fff;text-decoration:none;border-radius:12px;padding:13px;font-weight:600;margin-top:18px}
ol{padding-left:20px;margin:0}.note{font-size:13px;color:#5a7089;margin-top:16px}`;

const page = (title: string, inner: string) => `<!doctype html><html lang="sl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${CSS}</style><body><div class="card">${inner}</div></body></html>`;

export function welcomeCard(c: Card, url: string): string {
  return page('Urnik UC', `<div class="top"><h1>Urnik UC</h1><p>Pozdravljen(a), ${esc(c.name)}</p></div><div class="body">
<div class="row"><b>Spletna stran</b><span>${esc(url.replace(/^https?:\/\//, ''))}</span></div>
<div class="row"><b>Prijavno ime (e-naslov)</b><span>${esc(c.email)}</span></div>
<div class="row"><b>Začasno geslo</b><code>${esc(c.password)}</code></div>
<ol><li>Odpri stran in se prijavi.</li>${c.placeholder ? '<li>Vpiši svoj pravi e-naslov.</li>' : ''}<li>Izberi svoje geslo (vsaj 8 znakov, s črko in številko).</li><li>V razdelku Moje želje vpiši želje za naslednji mesec.</li></ol>
<a class="btn" href="${esc(url)}">Odpri Urnik UC</a>
<p class="note">Geslo je samo zate; ne deli ga naprej. Po prvi prijavi ga zamenjaš in začasno ne velja več.</p></div>`);
}
export function groupCard(url: string): string {
  return page('Urnik UC', `<div class="top"><h1>Urnik UC</h1><p>Naš urnik na enem mestu</p></div><div class="body">
<div class="row"><b>Spletna stran</b><span>${esc(url.replace(/^https?:\/\//, ''))}</span></div>
<ol><li>Svoje prijavno ime in začasno geslo dobiš osebno od Dragane (sporočilo ali e-pošta).</li><li>Ob prvi prijavi izbereš svoje geslo.</li><li>Tam vidiš svoj urnik, vpišeš želje in menjave.</li></ol>
<a class="btn" href="${esc(url)}">Odpri Urnik UC</a>
<p class="note">V skupino ne pišemo gesel.</p></div>`);
}
/** Plain text for a message or an e-mail. */
export function cardText(c: Card, url: string): string {
  return `Pozdravljen(a), ${c.name}!\n\nUrnik UC je pripravljen.\nStran: ${url}\nPrijavno ime: ${c.email}\nZačasno geslo: ${c.password}\n\nOb prvi prijavi ${c.placeholder ? 'vpišeš svoj pravi e-naslov in ' : ''}izbereš svoje geslo (vsaj 8 znakov, s črko in številko). Geslo je samo zate.`;
}
