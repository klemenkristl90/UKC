// Unannounced sick leave: reports wait for the admin, the schedule changes only after confirmation. Pure functions only.
import type { ISODate, SickReport } from './types';

export const SICK_STATUS_LABEL: Record<SickReport['status'], string> = {
  reported: 'prijavljeno, čaka admina', confirmed: 'potrjeno', rejected: 'zavrnjeno',
};

export const SICK_PENDING_LABEL = 'Bolniška prijavljena, čaka na potrditev admina';

/** True when the person has a report that covers the date and the admin has not decided yet. */
export function hasPendingSick(reports: Pick<SickReport, 'personId' | 'from' | 'to' | 'status'>[], personId: string, date: ISODate): boolean {
  return reports.some((r) => r.personId === personId && r.status === 'reported' && r.from <= date && date <= r.to);
}

/** Open reports that overlap the period of a new report of the same person. */
export function overlappingReport(reports: Pick<SickReport, 'personId' | 'from' | 'to' | 'status'>[], personId: string, from: ISODate, to: ISODate) {
  return reports.find((r) => r.personId === personId && r.status === 'reported' && r.from <= to && r.to >= from);
}

/** Key of a shift inside one report (a person has one shift per code and day). */
export const shiftKey = (s: { date: ISODate; code: string }) => `${s.date}|${s.code}`;
