// English texts for the Slovenian source phrases (exact match on the trimmed text). See i18n.ts.
import { EN_MORE } from './en2';

export const EN: Record<string, string> = {
  // navigation and shell
  'Moj urnik': 'My schedule', 'Urnik': 'Schedule', 'Uradni': 'Team', 'Uradni urnik': 'Team schedule', 'Želje': 'Requests', 'Moje želje': 'My requests',
  'Menjave': 'Swaps', 'Menjave in bolniška': 'Swaps & sick leave', 'Menjave in odsotnosti': 'Swaps & absences', 'Odsotnosti': 'Absences', 'Statistika': 'Statistics', 'Plača': 'Pay', 'Profil': 'Profile', 'Moj profil': 'My profile',
  'Imenik': 'Directory', 'Imenik zaposlenih': 'Staff directory', 'Obvestila': 'Notifications', 'Več': 'More', 'Demo': 'Demo',
  'Urgentni center': 'Emergency centre', 'Urnik UC': 'UC Schedule', 'Urnik UC, domov': 'UC Schedule, home',
  'Glavna navigacija': 'Main navigation', 'Glavna navigacija (telefon)': 'Main navigation (phone)',
  'Podatki so anonimizirani. Ponastavitev povrne začetno stanje demo podatkov.': 'Data are anonymised. Reset restores the initial demo data.',
  'Ponastavi demo': 'Reset demo',
  // my schedule
  'ni podatka': 'no data', 'Kdo dela z mano': 'Who works with me', 'sam(a) v izmeni': 'alone on the shift', 'Prevzamem od': 'I take over from', 'Delam z': 'I work with', 'Predam': 'I hand over to', 'Prej, zdaj, potem': 'Before, now, after',
  'Ni prijavljene osebe.': 'Nobody is signed in.', 'vikend / praznik': 'weekend / holiday', 'Danes': 'Today', 'Danes nimaš izmene.': 'No shift today.',
  'Naslednja izmena': 'Next shift', 'V objavljenih urnikih nimaš prihodnjih izmen.': 'No upcoming shifts in the published schedules.', 'Prihajajoče': 'Upcoming',
  'Nimaš prihajajočih izmen v objavljenih urnikih.': 'No upcoming shifts in the published schedules.', 'Prejšnji mesec': 'Previous month', 'Naslednji mesec': 'Next month',
  'Ta mesec nimaš vpisanih izmen.': 'You have no shifts this month.', 'Do konca meseca': 'Until the end of the month', 'Pretekle': 'Past',
  'Cel mesec v koledar (.ics)': 'Whole month to calendar (.ics)', '📅 Cel mesec v koledar (.ics)': '📅 Whole month to calendar (.ics)', 'Odpri uvoz v Google Koledarju': 'Open import in Google Calendar',
  '＋ Google Koledar': '＋ Google Calendar', 'prosto': 'free', 'cel dan': 'all day', 'čas ni določen': 'time not set', 'danes': 'today', 'jutri': 'tomorrow', 'pojutrišnjem': 'the day after tomorrow',
  'praznik': 'holiday', ', praznik': ', holiday',
  // official schedule
  'Objavljeni urnik za branje, kot na oglasni deski. Tvoja vrstica je poudarjena.': 'The published schedule to read, like a notice board. Your row is highlighted.',
  'Enota': 'Unit', 'Prejšnji objavljeni mesec': 'Previous published month', 'Mesec': 'Month', 'Naslednji objavljeni mesec': 'Next published month', 'Podatki o urniku': 'Schedule data',
  'Zaposleni': 'Staff', 'Za pripravnike ni določenih delovišč.': 'No work posts are set for interns.', 'Dan': 'Day', 'Zapri': 'Close', 'Ta dan ni vpisov.': 'No entries on this day.',
  'Legenda': 'Legend', 'dopoldne': 'morning', 'popoldne': 'afternoon', 'noč': 'night', 'vikend ali praznik': 'weekend or holiday', 'moje ime': 'my name', 'Legenda kod': 'Code legend',
  'Sivo ozadje v stolpcu: vikend ali praznik (rdeča številka).': 'Grey column background: weekend or holiday (red number).', 'Filter oseb': 'People filter',
  'Specialisti': 'Specialists', 'Specializanti in pripravniki': 'Residents and interns', 'Gostujoči': 'Guests', 'Vsi': 'All',
  // wishes
  'Uredi želje': 'Edit requests', 'Tuje želje lahko ureja samo admin urnika.': "Only the schedule admin can edit other people's requests.", 'Svoje želje lahko ureja samo prijavljena oseba.': 'Only the signed-in person can edit their own requests.',
  'Spremembe še niso oddane': 'Changes not submitted yet', 'Urejaš želje osebe': 'You are editing the requests of', 'Želje so oddane in zaklenjene.': 'Requests are submitted and locked.',
  'Odkleni in uredi': 'Unlock and edit', 'Urejaš že oddane želje. Spremembe veljajo šele, ko pritisneš': 'You are editing submitted requests. Changes only count once you press', 'Ponovno oddaj': 'Submit again',
  'Tapni dan ali več dni, nato izberi, kaj želiš dodati.': 'Tap a day or several days, then choose what to add.', 'Dodaj želje izbranim dnevom': 'Add requests to the selected days', 'Kaj želiš dodati?': 'What do you want to add?',
  'Naziv obveznosti': 'Name of commitment', 'npr. FZV do 13.00': 'e.g. FZV until 13.00', 'Od': 'From', 'Do': 'To', 'Dodaj zunanjo obveznost': 'Add external commitment', 'Nazaj': 'Back',
  'Vrsta želje': 'Type of request', 'Počisti izbrane dni': 'Clear selected days', 'Prekliči izbiro': 'Cancel selection', 'Da, odstrani vse': 'Yes, remove all', 'Prekliči': 'Cancel',
  'Razveljavi': 'Undo', 'Skrij obvestilo': 'Dismiss', '· brez želje': '· no request', 'Prekliči za ta dan': 'Cancel for this day', 'Odstrani': 'Remove',
  'Opomba k temu dnevu (vidi jo samo admin urnika)': 'Note for this day (only the schedule admin sees it)', 'neobvezno': 'optional', 'Povrni': 'Restore', 'Opomba za admina': 'Note for the admin',
  'Opomba za admina (vidi jo samo admin urnika)': 'Note for the admin (only the schedule admin sees it)', 'Kar ne gre v koledar.': "Whatever doesn't fit in the calendar.",
  'Shrani spremembe': 'Save changes', 'Prekliči spremembe': 'Discard changes', 'izmen do obveze': 'shifts to go',
  'Želje so samo za branje. Spremembo lahko zaprosiš pri adminu urnika; admin jo vnese sam.': 'Requests are read-only. You can ask the schedule admin for a change; the admin enters it.',
  'Prošnja je poslana adminu urnika.': 'The request was sent to the schedule admin.', 'Prošnja za spremembo: sporočilo adminu': 'Change request: message to the admin',
  'npr. prosto 2. in 3. namesto 3. in 4.': 'e.g. off on the 2nd and 3rd instead of the 3rd and 4th', 'Pošlji prošnjo': 'Send request', '↻ preklicano': '↻ cancelled',
  'Števec obveze': 'Obligation counter', 'Delovni dnevi': 'Working days', 'Delež zaposlitve': 'Employment share', 'Še za razpis': 'Still to schedule', 'Še ni želja.': 'No requests yet.',
  'Oddaje še ni.': 'Not submitted yet.', 'Za oddajo želja se najprej prijavi.': 'Sign in first to submit requests.', 'Mesec ': 'Month ', ' · odprto': ' · open', ' · zaklenjeno': ' · locked',
  'Oddaj želje': 'Submit requests', 'Oddaj': 'Submit', 'Ponavljaj tudi naslednji mesec': 'Repeat next month too',
  'črta zgoraj = nujno': 'line on top = urgent', 'ponavljajoča želja (velja tudi za naslednji mesec)': 'recurring request (also applies next month)', 'rdeča številka = praznik': 'red number = holiday',
  'Ni oddano': 'Not submitted', 'Oddano': 'Submitted', 'ne morem': "can't", 'Rok': 'Deadline',
  // swaps and sick leave
  'Brez opozoril. Po potrditvi menjavo potrdi še admin, urnik se spremeni šele nato.': 'No warnings. After the colleague confirms, the admin confirms too; the schedule only changes then.',
  'Za menjave in bolniško se prijavi.': 'Sign in for swaps and sick leave.', 'Pogled': 'View', 'Nobena prošnja ne čaka na tvojo potrditev.': 'No request is waiting for your confirmation.', 'Potrdi': 'Confirm', 'Zavrni': 'Decline',
  'Borza izmen': 'Shift exchange', 'Izmene, ki jih sodelavci ponujajo v prevzem. Prevzame lahko vsak, ki s tem ne krši pravil (počitek po nočni, dve izmeni isti dan, samostojnost). Prevzem vedno potrdi admin.': 'Shifts colleagues offer to hand over. Anyone who does not break the rules can take one (rest after a night, two shifts a day, independence). The admin always confirms.',
  'Na borzi ni ponudb.': 'No offers on the exchange.', 'Umakni ponudbo': 'Withdraw offer', 'Prevzemi': 'Take over', 'Moje prošnje': 'My requests', 'Nimaš še nobene prošnje.': 'You have no requests yet.',
  'Nova prošnja': 'New request', 'V objavljenem urniku nimaš prihodnjih izmen.': 'No upcoming shifts in the published schedule.', '1. Moja izmena': '1. My shift', 'Izberi izmeno …': 'Choose a shift …',
  '2. Vrsta': '2. Type', '3. S kom': '3. With whom', 'Izberi osebo …': 'Choose a person …', '4. Izmena sodelavca': "4. Colleague's shift", 'Oseba nima prihodnjih izmen.': 'This person has no upcoming shifts.',
  'Z nobeno izmeno te osebe menjava ni mogoča brez kršitve pravil. Izberi drugo osebo ali drugo svojo izmeno.': "No swap with this person's shifts is possible without breaking the rules. Choose another person or another shift of yours.",
  '· opozorilo za admina': '· warning for the admin', '3. Kdo prevzame': '3. Who takes over', 'Opomba (neobvezno)': 'Note (optional)', 'Oddaj prošnjo': 'Submit request',
  'Gumb se odklene, ko so izbrani izmena, vrsta in nasprotna stran.': 'The button unlocks once the shift, type and other party are chosen.', 'Status': 'Status', 'Ni prošenj s tem statusom.': 'No requests with this status.',
  'Preverjanje:': 'Check:', 'Razlog (obvezen pri zavrnitvi)': 'Reason (required when declining)', 'Potrdi menjavo': 'Confirm swap', 'Lahko prevzameš': 'You can take over',
  'Prvi, ki sprejme, dobi izmeno.': 'The first to accept gets the shift.', 'Sprejmem izmeno': 'I accept the shift', 'Ne morem': "I can't",
  'Prijavi nenapovedano bolniško': 'Report unplanned sick leave', 'Prijava gre takoj adminu. Tvoj urnik se spremeni, ko admin potrdi bolniško in uredi zamenjavo. Razloga ni treba navajati.': 'The report goes to the admin straight away. Your schedule changes once the admin confirms the sick leave and arranges a replacement. You do not need to give a reason.',
  'Kdo je zbolel': 'Who is sick', 'Pošlji prijavo adminu': 'Send report to the admin', 'V tvojem urniku se nič ne spremeni, dokler admin ne potrdi.': 'Nothing changes in your schedule until the admin confirms.',
  'Umakni prijavo': 'Withdraw report', 'Moje prijave': 'My reports', 'Nimaš prijav bolniške.': 'You have no sick leave reports.', 'Bolniška': 'Sick leave', 'Moje menjave': 'My swaps', 'Urnik za menjave': 'Schedule for swaps',
  // statistics
  'Za statistiko se prijavi.': 'Sign in for statistics.', 'Ni objavljenih urnikov.': 'No published schedules.', 'Obdobje': 'Period', 'Leto': 'Year', 'Ure': 'Hours', 'Nočne': 'Nights', 'Vikendi': 'Weekends', 'Prazniki': 'Holidays',
  'Dopust': 'Leave', 'Dni z izmeno': 'Days with a shift', 'Najdaljši niz zaporednih izmen': 'Longest run of consecutive shifts', 'Najbolj zasedeni dan v tednu': 'Busiest day of the week', 'Najpogostejša izmena': 'Most frequent shift',
  'Delež nočnih izmen': 'Share of night shifts', 'Vikendi brez izmene': 'Weekends without a shift', 'Saldo ur po mesecih': 'Hours balance by month', 'Po mesecih': 'By month', 'Izmene': 'Shifts', 'Obveza': 'Obligation', 'Saldo': 'Balance',
  'Vsaka izmena in vsak dan odsotnosti šteje 12 ur; obveza = delovni dnevi × 8 h × delež zaposlitve. LD, BS, SI, ŠD, KU so dnevi odsotnosti v urniku.': 'Every shift and every absence day counts 12 h; obligation = working days × 8 h × employment share. LD, BS, SI, ŠD, KU are absence days in the schedule.',
  'Primerjava s povprečjem kategorije': 'Comparison with the category average', 'Dnevi po enotah': 'Days by unit', 'Ni izmen.': 'No shifts.', 'Letni dopust: porabljen': 'Annual leave: used', 'Letni dopust: ostanek': 'Annual leave: remaining',
  'Bolniške (BS)': 'Sick leave (BS)', 'Izobraževanje (SI)': 'Training (SI)', 'Študijski dopust (ŠD)': 'Study leave (ŠD)', 'Koriščenje ur (KU)': 'Time off in lieu (KU)', 'Moje stanje dopusta in ur': 'My leave and hours status', 'Moje stanje danes': 'My status today', 'dni': 'days',
  // notifications
  'Označi vse kot prebrano': 'Mark all as read', 'Ni obvestil.': 'No notifications.', 'Za obvestila se prijavi.': 'Sign in for notifications.',
  // pay
  'Za plačo se prijavi.': 'Sign in for pay.', '🔒 Plače vidiš samo ti. Admin urnika drugih plač ne vidi. PDF in zneski ostanejo v tvojem profilu.': '🔒 Only you see your pay. The schedule admin cannot see anyone’s pay. PDFs and amounts stay in your profile.',
  '+ Naslednji mesec': '+ Next month', 'Bruto': 'Gross', 'Neto izplačilo': 'Net pay', 'Obremenitev': 'Burden', 'Dodatki': 'Allowances', 'Analiza meseca': 'Month analysis', 'Prispevki': 'Contributions', 'Akontacija dohodnine': 'Income tax advance', 'Neto': 'Net',
  'Odstrani PDF': 'Remove PDF', 'Izbriši mesec': 'Delete month', 'Bruto skupaj': 'Total gross', 'Neto skupaj': 'Total net', 'Najvišji bruto': 'Highest gross', 'Neto po mesecih': 'Net by month', 'Akontacija': 'Advance',
  'Prispevki delavca': 'Employee contributions', 'Plačana akontacija dohodnine': 'Income tax advance paid', 'Odmerjena dohodnina': 'Assessed income tax', 'Kaj zbrati za dohodnino': 'What to collect for income tax',
  'Uvoz iz JSON': 'Import from JSON', 'Uvozi': 'Import', 'Uvoz': 'Import', 'Dohodnina': 'Income tax', 'Preveri': 'Check', 'Samodejni uvoz prek Gmaila': 'Automatic import via Gmail',
  'Preveri plačilno listo z objavljenim urnikom': 'Check the payslip against the published schedule', 'Podatki s plačilne liste (ure in dnevi):': 'Payslip data (hours and days):', 'Preveri z urnikom': 'Check against schedule',
  'Pravilo': 'Rule', 'Plačilna lista': 'Payslip', 'Naloži PDF plačilne liste': 'Upload payslip PDF', 'Zamenjaj PDF': 'Replace PDF', 'Plačane ure (fond)': 'Paid hours (monthly norm)', 'Ure dopusta': 'Leave hours', 'Ure praznikov': 'Holiday hours', 'Ure bolniške': 'Sick hours', 'Ure nočnega dela': 'Night work hours', 'Dnevi prehrane': 'Meal days', 'Dnevi prevoza': 'Travel days',
  'Prostovoljno pokojninsko zavarovanje (€ v letu)': 'Voluntary pension insurance (€ per year)', 'Olajšave za vzdrževane (€ v letu)': 'Dependants relief (€ per year)', 'Drugi vir: podjemna pogodba, bruto zneski (vsak v svojo vrstico)': 'Second source: contract work, gross amounts (one per line)',
  'Davčna osnova (plačilne liste + drugi vir)': 'Tax base (payslips + second source)', 'Dohodnina po lestvici': 'Income tax by brackets', 'Plačane akontacije': 'Advances paid', 'Ocena: vračilo': 'Estimate: refund', 'Ocena: doplačilo': 'Estimate: extra to pay', 'Opomba': 'Note',
  // profile
  'Kontaktne podatke in obvestila urejaš sam(a). Kategorijo, delež zaposlitve, enote in vloge ureja admin urnika.': 'You edit your contact details and notifications yourself. The admin edits category, employment share, units and roles.',
  'Zaposlitev in vloge': 'Employment and roles', 'Enote': 'Units', 'Samostojnost': 'Independence', 'Mentor': 'Mentor', 'Vloge': 'Roles', 'Račun': 'Account', 'Uporabniki': 'Users', 'Slika profila': 'Profile picture', 'Trenutna slika profila': 'Current profile picture', 'Vgrajene slike': 'Built-in pictures', 'Odstrani sliko': 'Remove picture',
  'Osebni podatki in kontakt': 'Personal details and contact', 'Ime': 'First name', 'Priimek': 'Last name', 'E-naslov': 'Email', 'Telefon (neobvezno)': 'Phone (optional)', 'Pokaži telefon in e-naslov drugim zaposlenim': 'Show phone and email to other staff',
  'Shrani osebne podatke': 'Save personal details', 'Kroženje': 'Rotation', 'Matična ustanova': 'Home institution', 'Kroženje od': 'Rotation from', 'Kroženje do': 'Rotation to', 'Shrani kroženje': 'Save rotation', 'Dogodek': 'Event', 'nujno': 'urgent', 'Shrani obvestila': 'Save notifications',
  'Kopiraj': 'Copy', 'jaz': 'me', 'Telefon ni vpisan.': 'No phone entered.', 'Kontakt ni deljen.': 'Contact not shared.', 'Išči po imenu': 'Search by name', 'Išči po imenu ali nazivu …': 'Search by name or title …', 'Vse kategorije': 'All categories', 'Ni zadetkov.': 'No results.',
  'Videz in jezik': 'Appearance and language', 'Tema': 'Theme', 'Samodejno': 'Automatic', 'Svetla': 'Light', 'Temna': 'Dark', 'Jezik': 'Language', 'Slovenščina': 'Slovenian', 'English': 'English',
  'Preklopi temo': 'Switch theme', 'Jezik: slovenščina': 'Language: Slovenian', 'Language: English': 'Language: English',
  // pay / schedule extras
  'Pretekli': 'Past', 'Obvestilo': 'Notification', 'Obvestila (neprebrana)': 'Notifications (unread)',
};
export const EN_ORG: Record<string, string> = {
  'Organigram': 'Org chart', '👥 Imenik': '👥 Directory', '‹ Uradni urnik': '‹ Team schedule', 'Vodja urgence': 'Head of the emergency centre', 'Pomočnik vodje urgence': 'Deputy head',
  'Urniki': 'Scheduling', 'Gostujoči': 'Guests', 'Specializanti': 'Residents', 'Pripravniki': 'Interns', 'Specialisti': 'Specialists', 'oseba': 'person', 'oseb': 'people',
};
Object.assign(EN, EN_ORG);
Object.assign(EN, {
  'Prijava': 'Sign in', 'Odjava': 'Sign out', 'Demo računa': 'Demo accounts', 'ali z e-naslovom': 'or with email', 'Zapomni si me na tej napravi': 'Remember me on this device',
  'Pošlji povezavo za prijavo': 'Send sign-in link', 'Nimam računa: registracija': 'No account: register', 'Registracija': 'Register', 'Na prijavo': 'To sign in',
  'Admin urnika (pripravlja urnik)': 'Schedule admin (prepares the schedule)', 'Zaposlena (pogled zaposlenega)': 'Employee (employee view)', 'Prijavljen(a) kot': 'Signed in as',
  'Vpiši e-naslov. Poslali ti bomo povezavo za prijavo, gesla ne potrebuješ.': 'Enter your email. We will send you a sign-in link, no password needed.',
  'Prijava je simulirana: e-pošta se ne pošlje, gesel ni (v pravi različici povezavo klikneš v e-pošti). Z "Zapomni si me" ostaneš prijavljen tudi po zaprtju brskalnika.': 'Sign-in is simulated: no email is sent, there are no passwords (in the real version you click the link in the email). With "Remember me" you stay signed in after closing the browser.',
});
Object.assign(EN, {
  'Prijava z e-pošto. Nove račune potrdi administrator.': 'Sign in with e-mail. New accounts are approved by the administrator.',
  'E-pošta': 'E-mail', 'Geslo': 'Password', 'Prijavi se': 'Sign in', 'Ustvari račun': 'Create account', 'Pozabljeno geslo': 'Forgotten password',
  'Pošlji povezavo': 'Send link', 'Nazaj na prijavo': 'Back to sign in', 'Ponastavi geslo': 'Reset password', 'Novo geslo': 'New password',
  'Shrani novo geslo': 'Save new password', 'Registriraj se': 'Register', 'Že imam račun': 'I already have an account', 'ali z e-pošto in geslom': 'or with e-mail and password',
  'Vpiši geslo.': 'Enter your password.', 'Geslo naj ima vsaj 8 znakov.': 'Password needs at least 8 characters.', 'Vsaj 8 znakov.': 'At least 8 characters.',
  'Vse strani': 'All pages', 'Moj račun': 'My account', 'Videz in jezik': 'Appearance and language',
});
Object.assign(EN, { 'Želje za naslednji mesec → Moje želje': 'Wishes for next month → My wishes', '⇄ Odpri menjave': '⇄ Open swaps' });
// The hand-written entries above win over the collected list.
for (const [k, v] of Object.entries(EN_MORE)) if (EN[k] === undefined) EN[k] = v;
