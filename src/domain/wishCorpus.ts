// Synthetic corpus of how employees really write wishes in e-mail. Modelled on three years (2024-2026) of real
// messages, but every sentence here is rewritten: no names, no personal reasons, only the shape of the writing.
// Used by wishCorpus.test.ts to measure how much of real-world writing the free-text parser understands.
//
// `e` is the gold answer: the wishes a careful person would enter, as [type, days] pairs.
// `days` is a list like "3,10,15-18", "w3" (every Thursday), "all" (whole month); leave (LD) is read without
// Saturdays and Sundays, as the app does. `e: null` means the sentence is NOT a day wish the app can hold
// (counts, "N of these days", narrative, unknown codes): the right behaviour is to say "not understood", not to guess.

export interface CorpusCase { id: string; month: string; text: string; e: Array<[string, string]> | null; group: string; /** Wanted number of shifts in the month [min, max]. */ w?: [number | null, number | null] }

const c = (group: string, id: string, month: string, text: string, e: Array<[string, string]> | null, w?: [number | null, number | null]): CorpusCase => ({ group, id, month, text, e, ...(w ? { w } : {}) });

export const WISH_CORPUS: CorpusCase[] = [
  // --- 1. one line per day with the shift written after it (the most common way of writing) ---
  c('dan-s-izmeno', 'L01', '2026-12', '3.12. EzB dnevni - imam vaje', [['WD', '3']]),
  c('dan-s-izmeno', 'L02', '2026-12', '5.12. EzB nočni', [['WN', '5']]),
  c('dan-s-izmeno', 'L03', '2026-12', '9.12. -13.12. zaseden - vaje na fakulteti', [['X', '9-13']]),
  c('dan-s-izmeno', 'L04', '2026-12', '16.12. EzB dnevni - vaje ogled', [['WD', '16']]),
  c('dan-s-izmeno', 'L05', '2026-12', '23.12. EzB nočni\n26.12. EzB dnevni', [['WN', '23'], ['WD', '26']]),
  c('dan-s-izmeno', 'L06', '2026-12', '5.1. EzB dnevni', []),
  c('dan-s-izmeno', 'L07', '2027-01', '2.1. EzB dan\n23.1. EzB noč\n26.1. EzB dan\n28.1. EzB noč', [['WD', '2,26'], ['WN', '23,28']]),
  c('dan-s-izmeno', 'L08', '2027-03', '8.3. nočni vozni (Y)\n18.3. nočni vozni (Y)', [['WN', '8,18']]),
  c('dan-s-izmeno', 'L09', '2026-11', 'Delam pa lahko:\n3.11. EzB dnevna\n9.11. EzB dnevna\n21.11. EzB nočna', [['WD', '3,9'], ['WN', '21']]),
  c('dan-s-izmeno', 'L10', '2027-07', '- 10. nočni\n- 19. nočni\n- 22. in 23. nočni', [['WN', '10,19,22,23']]),
  c('dan-s-izmeno', 'L11', '2027-07', 'dnevna izmena 7.00-20.30: 6.7., 9.7., 14.7., 16.7., 23.7.\nnočna izmena 19.00-8.30: 17.7., 24.7.', [['WD', '6,9,14,16,23'], ['WN', '17,24']]),
  c('dan-s-izmeno', 'L12', '2027-03', '13.3. dnevno - nočno lahko', [['WD', '13']]),
  // --- 2. a label, then the days ---
  c('naslov-in-dnevi', 'N01', '2026-09', 'Dnevni: 3., 10., 15., 17., 18., 30', [['WD', '3,10,15,17,18,30']]),
  c('naslov-in-dnevi', 'N02', '2026-09', 'Nočni: 4., 12., 26.', [['WN', '4,12,26']]),
  c('naslov-in-dnevi', 'N03', '2027-02', 'NE morem: 4., 5., 23., 24., 25.', [['X', '4,5,23,24,25']]),
  c('naslov-in-dnevi', 'N04', '2026-09', 'SI imam: 7.9. in 23.9.', [['SI', '7,23']]),
  c('naslov-in-dnevi', 'N05', '2026-09', 'Prosim prosto: 19-22.9.', [['F', '19-22']]),
  c('naslov-in-dnevi', 'N06', '2026-11', 'Novembra se začnejo obveznosti na fakulteti, tukaj sporočam kdaj ne morem:\n5.11.\n7.11.\n11.11.-15.11.\n21.11.', [['X', '5,7,11-15,21']]),
  c('naslov-in-dnevi', 'N07', '2026-11', 'SI: 8.11., 18.11.', [['SI', '8,18']]),
  c('naslov-in-dnevi', 'N08', '2027-01', 'Pošiljam katere dneve sem zasedena:\n- 14.1.\n- 15.1.\n- 19.1.\n- 27.1.\n- 4.2.', [['X', '14,15,19,27']]),
  c('naslov-in-dnevi', 'N09', '2026-12', 'rabim fraj 2.,4.,17.,', [['F', '2,4,17']]),
  c('naslov-in-dnevi', 'N10', '2026-09', 'pra za free:\n19-20sept\n23-28 sept', [['F', '19,20,23-28']]),
  // --- 3. leave and absences ---
  c('dopust', 'D01', '2027-04', 'v aprilu bom od 11. - 21.4. (vključno z 21.) koristila stari dopust', [['LD', '11-21']]),
  c('dopust', 'D02', '2027-04', '26.4 - 6.5. LD', [['LD', '26-30']]),
  c('dopust', 'D03', '2027-07', 'LD: 26.7. – 20.8.', [['LD', '26-31']]),
  c('dopust', 'D04', '2027-08', 'želim dopust od 10. do vključno 18. avgusta', [['LD', '10-18']]),
  c('dopust', 'D05', '2026-12', 'RLD 23-27. če gre', [['LD', '23-27']]),
  c('dopust', 'D06', '2027-01', 'Januarja bi LD koristila 5., 6., 7.1.', [['LD', '5-7']]),
  c('dopust', 'D07', '2025-12', 'Koristila bom LD 22., 23., 24. (ostalo do konca leta LD pri drugem delodajalcu).', [['LD', '22-24']]),
  c('dopust', 'D08', '2027-06', '20.6. - 30.6. LD (LD ZD 27.6., ostale delovne dni LD UKC)', [['LD', '20-30']]),
  c('dopust', 'D09', '2027-07', '18.7-18.8. LD', [['LD', '18-31']]),
  c('dopust', 'D10', '2026-07', 'Letni dopust: 18.7.-18.8.', [['LD', '18-31']]),
  c('dopust', 'D11', '2027-08', 'Od 31.8. dalje koristim LD (vsaj do 18.10.).', [['LD', '31']]),
  c('dopust', 'D12', '2027-08', 'v avgustu bom na dopustu do 12.', [['LD', '1-12']]),
  c('dopust', 'D13', '2027-03', 'bolniška od 8. do 12.3.', [['BS', '8-12']]),
  c('dopust', 'D14', '2027-05', 'kongres 12.-14.5.', [['SI', '12-14']]),
  // --- 4. free days ---
  c('prosto', 'F01', '2027-05', 'edini fraj dan v maju rabim 26.5.', [['F', '26']]),
  c('prosto', 'F02', '2027-02', '12.2. prosim prosto', [['F', '12']]),
  c('prosto', 'F03', '2027-06', '12.6. - do vključno 16.6. prosim prosto', [['F', '12-16']]),
  c('prosto', 'F04', '2027-08', 'prosila bi prosto vikend 14.-16. in 22.-23.', [['F', '14-16,22,23']]),
  c('prosto', 'F05', '2026-10', 'Prosim za fraj:\n1. Okt. Dnevno\n7. Okt. Dnevno\n16.okt. Dnevno in nočno\n22.okt. - 3. nov.', [['XD', '1,7'], ['F', '16,22-31']]),
  c('prosto', 'F06', '2027-08', 'Če bi šlo čez bi prosila tudi prost vikend 24. in 25. 8.', [['F', '24,25']]),
  c('prosto', 'F07', '2027-06', '2.6. prosto - izpit', [['F', '2']]),
  c('prosto', 'F08', '2027-03', 'frej bi imela 9. in 10.', [['F', '9,10']]),
  // --- 5. cannot work / do not put me on nights or days ---
  c('ne-morem', 'X01', '2027-07', '26.7. ne morem delati nočne službe', [['XN', '26']]),
  c('ne-morem', 'X02', '2027-07', 'prosim, da se me tudi 25.7. ne piše nočno; dnevna je ok', [['XN', '25']]),
  c('ne-morem', 'X03', '2027-03', 'Četrtki pa kot vedno brez nočne, prosim', [['XN', 'w3']]),
  c('ne-morem', 'X04', '2026-09', 'tako da me ne bo v UC 6., 8., 13.', [['X', '6,8,13']]),
  c('ne-morem', 'X05', '2027-08', 'dan pred odhodom 9.8. ne bi bila nočna', [['XN', '9']]),
  c('ne-morem', 'X06', '2027-03', 'Najmanj mi ustrezajo torki.', [['X', 'w1']]),
  c('ne-morem', 'X07', '2027-03', 'ne morem v ponedeljek 8. in torek 9.', [['X', '8,9']]),
  c('ne-morem', 'X08', '2027-03', 'v sredo 10.3. nikakor ne morem zaradi izpita', [['X', '10']]),
  c('ne-morem', 'X09', '2027-03', 'Ne morem 5.3. in 6.3. ter 12.3.', [['X', '5,6,12']]),
  c('ne-morem', 'X10', '2027-03', 'sem zasedena 17.', [['X', '17']]),
  // --- 6. work for another employer / institution ---
  c('drugje', 'E01', '2027-01', '6.1. MF\n11.1. FZV\n12.1. FZV', [['EXT', '6,11,12']]),
  c('drugje', 'E02', '2027-01', '13.1. EHP do 13.00', [['EXT', '13']]),
  c('drugje', 'E03', '2027-01', '20.1. SI (UKC)\n21.1. SI (UKC)', [['SI', '20,21']]),
  c('drugje', 'E04', '2026-12', 'Predvidoma bom delal na PHE 31.12. in 1.1.', [['EXT', '31']]),
  c('drugje', 'E05', '2027-08', 'Četrtke delam v drugi bolnišnici', [['EXT', 'w3']]),
  c('drugje', 'E06', '2027-07', 'Odsoten zaradi obveznosti na MF/FZV: 10.7. izpit', [['EXT', '10']]),
  c('drugje', 'E07', '2026-10', 'Če bo šlo skozi, prosim HNMP 14.10. in 15.10.', [['EXT', '14,15']]),
  c('drugje', 'E08', '2027-05', '8.-12.maj: kongres v tujini', [['SI', '8-12']]),
  c('drugje', 'E09', '2027-06', '29.jun - 1jul: konferenca', [['SI', '29,30']]),
  // --- 7. what the app cannot hold (counts, "N of these days", hours, narrative): must be reported, not guessed ---
  // --- 4. "N out of these days" and the number of shifts (supported since 24. 12. 2026) ---
  c('izmed-dni', 'P01', '2027-02', 'Rada bi 2x nočno izmed 10., 13., 14.', [['WN*2', '10,13,14']]),
  c('izmed-dni', 'P02', '2027-02', 'dve nočni izmed 10, 11, 17. Ne zaporedoma', [['WN*2n', '10,11,17']]),
  c('izmed-dni', 'P03', '2027-02', 'nočno 10. ali 13.', [['WN*1', '10,13']]),
  c('izmed-dni', 'P04', '2027-02', '1x dnevno izmed 3, 4, 5, 6', [['WD*1', '3-6']]),
  c('st-izmen', 'P05', '2027-02', 'vsaj 12 izmen', [], [12, null]),
  c('st-izmen', 'P06', '2027-02', 'Piši me 15x', [], [15, 15]),
  c('st-izmen', 'P07', '2027-02', 'prosim 12-15 izmen', [], [12, 15]),
  c('st-izmen', 'P08', '2027-02', 'največ 14 izmen', [], [null, 14]),
  c('ne-podprto', 'U01', '2027-02', 'Februar: lahko 2-3x dnevna', null),
  c('ne-podprto', 'U02', '2027-04', 'aprila lahko 2x X:10, 13, 14, 15, 16, 17.\nProsila bi samo, da nista zapored.', null),
  c('ne-podprto', 'U03', '2026-10', 'oktobra lahko X 13. ali 14.10.', null),
  c('ne-podprto', 'U04', '2027-01', 'za januar če gre vsaj 1x:\nX: 4. ali 5. 1 ali 25. ali 26. ali 29.1', null),
  c('ne-podprto', 'U05', '2027-01', 'mene lahko pišeš 1-2x v dnevno (nočnih se ne delam) na te datume:13, 19, 20, 30, 31.', null),
  c('ne-podprto', 'U06', '2027-05', 'V maju me piši vsaj 16x, ostalo kot boš rabila', [], [16, null]),
  c('ne-podprto', 'U07', '2026-11', 'KU se mi lahko piše na dneve: 11.11., 12.11., 13.11., 15.11., 25.11. ali 29.11.', null),
  c('ne-podprto', 'U08', '2026-11', 'Zato bi si ta mesec pisal 24 ur in KU 24 ur, skupaj 48 ur.', null),
  c('ne-podprto', 'U09', '2027-08', 'Avgusta imam delovno obvezo 110,4 h, to nanese 9 izmen.', null),
  c('ne-podprto', 'U10', '2027-01', 'Delala bom skrajšani delovni čas, 12 h tedensko.', null),
  c('ne-podprto', 'U11', '2027-07', '- 20. in 21. karkoli', null),
  c('ne-podprto', 'U12', '2027-01', 'Ostalo sem lahko vse.', null),
  c('ne-podprto', 'U13', '2027-01', '4.1. X 2', null),
  c('ne-podprto', 'U14', '2027-09', '- 15.9. PA1D\n- 16.9. PA2D\n- 21.9. PA1D', null),
  c('ne-podprto', 'U15', '2027-03', 'Prosim zaenkrat ne nočnih.', null),
  c('ne-podprto', 'U16', '2027-05', 'Z dr. M. sem se dogovorila, da sem lahko 7x pri vas.', null),
  c('ne-podprto', 'U17', '2027-02', '4.2. dopoldne FZV, potem Y amb', null),
  c('ne-podprto', 'U18', '2026-09', 'Ostalo pa velja kot sva se pogovarjali (15,20,22,27,29)', null),
  // --- 8. phrases from a simulated schedule-maker (24. 12. 2026) ---
  c('simulacija', 'S01', '2027-02', 'Ne me pisati dnevne: 1. 2. 5. 6. 7. 9. 10.', [['XD', '1,2,5,6,7,9,10']]),
  c('simulacija', 'S02', '2027-02', 'Ne me pisati nočne: 1. 5. 6. 7. 8. 9.', [['XN', '1,5,6,7,8,9']]),
  c('simulacija', 'S03', '2027-02', 'ne vikend nočnih', [['XN', 'w5,w6']]),
  c('simulacija', 'S04', '2027-02', 'ne bi bil nočni ob torkih', [['XN', 'w1']]),
  c('simulacija', 'S05', '2027-02', 'Prosta bi bila od 13. do 21. 2.', [['F', '13-21']]),
  c('simulacija', 'S06', '2027-02', 'RLD 13.–21. feb., porabim 3 DNI', null),
  c('simulacija', 'S07', '2027-02', 'LD med 8 in 14', [['LD', '9-13']]),
  c('simulacija', 'S08', '2027-02', '12.2. prosim prosto · 14.–16.2. prosim prosto · 27.2. prosim prosto', [['F', '12,14-16,27']]),
  c('simulacija', 'S09', '2027-02', 'proste dni 2. in 3. 2., dopust pa 18., 24.-26.', [['F', '2,3'], ['LD', '18,24-26']]),
  c('simulacija', 'S10', '2027-02', 'dopust med 8. in 14.', [['LD', '9-13']]),
];
