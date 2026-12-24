// Requests of employees (absences and late wishes): labels and checks. Pure.
import { leaveRangeProblem } from './leaveDays';
import type { RequestStatus, RequestType, StaffRequest } from './types';

export const REQUEST_TYPE_LABEL: Record<RequestType, string> = {
  leave: 'Dopust', sick: 'Bolniška', childcare: 'Nega otroka', education: 'Izobraževanje', shift_wish: 'Želena izmena',
  unavailable: 'Ne morem delati', swap: 'Zamenjava izmene', hours: 'Popravek evidentiranih ur', other: 'Druga zahteva',
};
export const REQUEST_TYPES = Object.keys(REQUEST_TYPE_LABEL) as RequestType[];
export const REQUEST_STATUS_LABEL: Record<RequestStatus, string> = {
  draft: 'Osnutek', submitted: 'Oddano', in_review: 'V obravnavi', approved: 'Potrjeno', rejected: 'Zavrnjeno', cancelled: 'Preklicano',
};
/** Where a kind of request is filed: absences in Menjave in odsotnosti, late wishes in Moje želje. Other kinds are no longer offered. */
export type RequestScope = 'absence' | 'wish';
export const REQUEST_KINDS: Record<RequestScope, RequestType[]> = { absence: ['leave', 'childcare', 'education'], wish: ['shift_wish', 'unavailable'] };
/** Waiting for the administrator. */
export const isOpen = (r: Pick<StaffRequest, 'status'>) => r.status === 'submitted' || r.status === 'in_review';
/** What approval does, told to the person before they submit. */
export const REQUEST_EFFECT: Record<RequestType, string> = {
  leave: 'Po potrditvi se v objavljeni urnik vpiše LD; tvoje izmene v tem obdobju se sprostijo.',
  sick: 'Po potrditvi se v objavljeni urnik vpiše BS; tvoje izmene dobijo zamenjavo.',
  childcare: 'Po potrditvi se v objavljeni urnik vpiše NEGA; tvoje izmene se sprostijo.',
  education: 'Po potrditvi se v objavljeni urnik vpiše SI; tvoje izmene se sprostijo.',
  shift_wish: 'Po potrditvi se želja vpiše med želje za ta dan in jo urednik vidi pri sestavi urnika.',
  unavailable: 'Po potrditvi se dan označi kot »ne morem« in urednik to vidi pri sestavi urnika.',
  swap: 'Zamenjavo predlagaš na strani Menjave: sodelavec jo sprejme, administrator potrdi, urnik se posodobi.',
  hours: 'Po potrditvi se popravek prišteje k evidenci ur tega meseca.',
  other: 'Administrator odgovori s komentarjem.',
};
export const MAX_ATTACHMENT_BYTES = 1_000_000; // PDF or picture; the server refuses more

export type RequestDraft = Pick<StaffRequest, 'type' | 'from' | 'to' | 'description' | 'shiftCode' | 'hours' | 'attachmentName' | 'attachmentData'>;
export function validateRequest(d: RequestDraft): Record<string, string> {
  const e: Record<string, string> = {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.from)) e.from = 'Izberi datum.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.to)) e.to = 'Izberi datum.';
  else if (d.from && d.to < d.from) e.to = 'Konec ne more biti pred začetkom.';
  else if (d.from && (Date.parse(d.to) - Date.parse(d.from)) / 86400000 > 92) e.to = 'Obdobje je lahko dolgo največ tri mesece.';
  if (d.type === 'shift_wish' && !d.shiftCode) e.shiftCode = 'Izberi izmeno.';
  if (d.type === 'hours' && (!Number.isFinite(d.hours) || !d.hours || Math.abs(d.hours!) > 100)) e.hours = 'Vpiši število ur, npr. 2 ali -1,5.';
  if ((d.type === 'other' || d.type === 'hours') && d.description.trim().length < 5) e.description = 'Opiši zahtevo (vsaj nekaj besed).';
  if (d.description.length > 2000) e.description = 'Opis je predolg.';
  if (d.type === 'leave' && !e.from && !e.to) { const p = leaveRangeProblem(d.from, d.to); if (p) e.from = p; }
  if (d.type === 'swap') e.type = 'Zamenjavo predlagaš na strani Menjave.';
  return e;
}
