import { parseWishText } from '../src/domain/wishText';
import seed from '../server/seed.generated.json';
const h=(seed as any).tables.holidays;
for (const t of process.argv.slice(2)) { const r=parseWishText(t,'2027-02',h); console.log(JSON.stringify(t),'=>',r.items.map(i=>i.type+':'+i.dates.map(x=>+x.slice(8))).join(' | ')||'—', r.unknown.length?'[?]':''); }
