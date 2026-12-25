// Shared domain model. Table and field names are English; UI text is Slovenian.
// Every module reads and writes these shapes through src/data/db.ts.

export type ISODate = string; // 'YYYY-MM-DD'
export type YearMonth = string; // 'YYYY-MM'
export type Id = string;

export type UnitId = 'EZB' | 'EZP' | 'MK' | 'POD' | 'PRIP';

export interface Unit {
  id: UnitId;
  name: string;
  /** 'people' = people in rows, days in columns. 'posts' = days in rows, work posts in columns (pripravniki). */
  layout: 'people' | 'posts';
}

export type Role = 'superadmin' | 'unit_editor' | 'head' | 'employee' | 'rotating';

export type PersonCategory =
  | 'specialist'
  | 'specializant'
  | 'rotating_specializant'
  | 'sekundarij'
  | 'pripravnik'
  | 'guest';

export interface Person {
  id: Id;
  firstName: string;
  lastName: string;
  /** Display name, e.g. "Specialist 01". Demo data is anonymised. */
  displayName: string;
  email: string;
  category: PersonCategory;
  /** Employment share in percent, 0–100. */
  employmentPct: number;
  /** Units the person may work in. */
  units: UnitId[];
  /** May work alone (false = needs a supervisor on the same shift). */
  independent: boolean;
  mentorId?: Id;
  active: boolean;
  /** Contact phone, edited by the person (auth module). */
  phone?: string;
  /** Rotation period and home institution for rotating staff. */
  rotationFrom?: ISODate;
  rotationTo?: ISODate;
  homeInstitution?: string;
  /** What and how the person wants to be notified; defaults in domain/notificationPrefs.ts. */
  notificationPrefs?: import('./notificationPrefs').NotificationPrefs;
  /** Place in the organigram of the emergency centre (Imenik). Missing = an ordinary member of the category. */
  orgRole?: 'head' | 'deputy' | 'scheduler';
  /** Superior in the organigram (Person.id). Missing = a root. Written only by the schedule head (superadmin). */
  orgParentId?: Id;
  /** Position among siblings in the organigram (0 = first). Missing = after the numbered ones, by name. */
  orgOrder?: number;
  /** false = never placed on rosters (e.g. head of department). Missing = rostered. */
  rostered?: boolean;
  /** Schedule editor's note about the person (visible to editors only). */
  scheduleNote?: string;
  /** Annual leave quota in days. Missing = DEFAULT_ANNUAL_LEAVE_DAYS (assumption, see domain/stats.ts). */
  annualLeaveDays?: number;
  /** Leave days allocated for 2027. With `leaveCarryOver2026` it replaces `annualLeaveDays` for 2027 (domain/leaveAllowance). Missing = old behaviour. */
  leaveAllocated2027?: number;
  /** Leave days left over from 2026; used first. Missing = 0. */
  leaveCarryOver2026?: number;
  /**
   * Opening status entered by the admin (from HR): at the START of `month` the person had `leaveDays` days of leave left and
   * an hours balance of `hours`. The app adds the published schedule from that month on (domain/status.ts).
   * Missing = the year starts at 0 h and with the full quota.
   */
  openingBalance?: { month: YearMonth; leaveDays: number; hours: number };
  /** Opening balance the person entered themselves; it counts only after the administrator confirms it. */
  openingProposal?: { month: YearMonth; leaveDays: number; hours: number; at: string; rejected?: string };
  /** Profile picture chosen by the person: a built-in preset or a small uploaded image. Missing = initials. */
  avatar?: PersonAvatar;
  /** Phone and e-mail visible to other employees in the directory. Missing = true (shared by default). */
  shareContact?: boolean;
  /** Free-text job title shown in the directory, e.g. "specialist urgentne medicine". */
  title?: string;
  /** How colleagues should reach the person first. */
  preferredContact?: 'phone' | 'email' | 'both';
}

export type PersonAvatar = { kind: 'preset'; id: string } | { kind: 'upload'; dataUrl: string };

export interface UserAccount {
  id: Id;
  personId: Id;
  email: string;
  /** Demo only: plain marker, never a real password. */
  status: 'invited' | 'pending_approval' | 'active' | 'disabled';
  roles: Role[];
  /** For unit_editor: which units they edit. */
  editorOf: UnitId[];
  createdAt: string;
  /** Who sent the invitation (person id). */
  invitedBy?: Id;
  /** Who approved or rejected a self-registration, and when. */
  decidedBy?: Id;
  decidedAt?: string;
  /** Self-registration was rejected (status is 'disabled'). */
  rejected?: boolean;
}

export type ShiftKind = 'shift' | 'absence' | 'other';

export interface ShiftType {
  code: string;
  name: string;
  unit: UnitId | null;
  kind: ShiftKind;
  /** 'HH:MM', weekday times. */
  start?: string;
  end?: string;
  /** Weekend/holiday times when they differ. */
  weekendStart?: string;
  weekendEnd?: string;
  /** Hours credited toward the monthly obligation. */
  creditHours: number;
  isNight: boolean;
  /** Coverage group this code counts toward, e.g. BD1..BD4 -> 'BD'. */
  group: string;
  color: string;
  /** Unverified rule or meaning; shown in settings as "predpostavka". */
  assumption?: boolean;
  /** How the informative pay calculation treats the hours: on-call duty (dežurstvo) or standby (pripravljenost). Missing = ordinary work. */
  payKind?: 'duty' | 'standby';
}

export interface CoverageRule {
  id: Id;
  unit: UnitId;
  group: string;
  /** 'all' | 'weekday' | 'weekend_holiday' */
  dayType: 'all' | 'weekday' | 'weekend_holiday';
  min: number;
  max: number | null;
  /** 'required' (default): a gap is an error and is filled first. 'recommended': filled when people are left, a gap is only a warning. */
  level?: 'required' | 'recommended';
  assumption?: boolean;
}

export interface Holiday {
  date: ISODate;
  name: string;
}

export interface MonthPeriod {
  month: YearMonth;
  wishDeadline: ISODate;
  status: 'collecting' | 'locked' | 'draft' | 'published';
}

export type WishType =
  | 'WD' // želim dan
  | 'WN' // želim noč
  | 'X' // ne morem
  | 'XD' // ne dan
  | 'XN' // ne noč
  | 'F' // prosto prosim
  | 'LD' // dopust
  | 'SI' // izobraževanje
  | 'BS' // bolniška
  | 'KU' // koriščenje ur
  | 'EXT' // zunanja obveznost
  | 'MENTOR'; // mentorski dan

export interface Wish {
  id: Id;
  personId: Id;
  date: ISODate;
  type: WishType;
  priority: 'must' | 'nice';
  /** Wishes sharing an altGroup mean "one of these days". */
  altGroup?: string;
  /** For an altGroup: how many of the days the person wants (missing = 1). */
  pick?: number;
  /** For an altGroup: the chosen days must not follow each other. */
  noConsecutive?: boolean;
  /** For EXT: 'HH:MM'–'HH:MM' and a label, e.g. "FZV do 13.00". */
  from?: string;
  to?: string;
  label?: string;
  note?: string;
  /** Also taken into the next month (copied with the same day of the month, see carryRecurring in wishes/actions.ts). */
  recurring?: boolean;
  /** This wish was copied from the previous month's recurring wish. */
  carried?: boolean;
}

export interface StandingWish {
  id: Id;
  personId: Id;
  /** 0 = Monday … 6 = Sunday; null = every day. */
  weekday: number | null;
  /** Applies only to weekends when true. */
  weekendOnly?: boolean;
  type: WishType;
  note?: string;
  /** Days on which the person switched this standing wish off (Moj mesec). */
  exceptDates?: ISODate[];
}

/** One submission per person and month (Moj mesec). */
export interface WishSubmission {
  id: Id;
  personId: Id;
  month: YearMonth;
  status: 'draft' | 'submitted';
  submittedAt?: string;
  wantedDayShifts?: number;
  wantedNightShifts?: number;
  noOvertime?: boolean;
  awayWholeMonth?: boolean;
  /** How many shifts in the month the person would like (all kinds together); the schedule keeps its target inside this range. */
  wantedShiftsMin?: number;
  wantedShiftsMax?: number;
  /** The scheduler has seen the submission / confirmed it (cleared when the person submits again). */
  seenAt?: string;
  seenBy?: Id;
  confirmedAt?: string;
  /** The single note of the submission ("Opomba za admina"); visible to the owner and the superadmin only. */
  freeText?: string;
  /** Set while a submitted month is unlocked for editing: the wishes as they were submitted (see domain/wishes.ts). */
  unlockSnapshot?: WishSnapshotItem[];
  unlockedAt?: string;
}

/** One manual wish as it was at submission time; the basis of the change summary sent to the admin. */
export interface WishSnapshotItem {
  date: ISODate;
  type: WishType;
  label?: string;
  from?: string;
  to?: string;
}

export interface ScheduleVersion {
  id: Id;
  month: YearMonth;
  unit: UnitId;
  status: 'draft' | 'review' | 'published';
  /** 1, 2, 3 … per month and unit. */
  number: number;
  createdBy: Id;
  createdAt: string;
  publishedAt?: string;
  /** ISO time at which the admin's app publishes this version by itself (set from the publish dialog). */
  scheduledAt?: string;
}

export interface Assignment {
  id: Id;
  versionId: Id;
  personId: Id;
  date: ISODate;
  /** Normalised shift code (see shiftTypes). */
  code: string;
  /** For 'posts' layout units: the work post (column), e.g. 'DOP1'. */
  post?: string;
  locked?: boolean;
  /** The entry goes against a wish of the person and the editor confirmed it (who and when). */
  wishOverride?: { by: Id; at: string };
  source: 'manual' | 'import' | 'generator' | 'swap';
}

export interface Absence {
  id: Id;
  personId: Id;
  type: 'LD' | 'SI' | 'KU' | 'BS' | 'ŠD' | 'OTHER';
  from: ISODate;
  to: ISODate;
  status: 'requested' | 'approved' | 'rejected';
  note?: string;
  createdAt: string;
  /** Who entered it when not the person (admin). */
  enteredBy?: Id;
  decidedBy?: Id;
  decidedAt?: string;
  /** Admin's reason, shown to the owner. */
  decisionNote?: string;
}

export interface SwapRequest {
  id: Id;
  type: 'swap' | 'takeover' | 'market';
  requesterId: Id;
  /** Requester's shift. */
  fromDate: ISODate;
  fromCode: string;
  counterpartId?: Id;
  /** Counterpart's shift (swap only). */
  toDate?: ISODate;
  toCode?: string;
  status: 'waiting_counterpart' | 'waiting_admin' | 'approved' | 'rejected' | 'cancelled';
  note?: string;
  createdAt: string;
  /** Warnings found by the rule check when the counterpart agreed (shown to the admin). */
  checkNote?: string;
  /** Person who decided (the admin; the counterpart when declining). 'system' only in rows of older versions. */
  decidedBy?: Id;
  decidedAt?: string;
  /** Reason given on rejection or approval. */
  decisionNote?: string;
}

export interface AppNotification {
  id: Id;
  personId: Id;
  kind: string;
  text: string;
  read: boolean;
  createdAt: string;
  /** Plain route name to open on click, e.g. 'menjave'. */
  link?: string;
}

export interface AuditEntry {
  id: Id;
  at: string;
  actorId: Id;
  action: string;
  detail: string;
}

/** Work post = a column of a 'posts' layout schedule (pripravniki), e.g. DOP1. Editable code list. */
export interface WorkPost {
  id: Id;
  unit: UnitId;
  label: string;
  /** Column group, e.g. 'UC EzB'. */
  section: string;
  /** 'HH:MM' */
  start?: string;
  end?: string;
  /** Shift type code credited for a day on this post. */
  code: string;
  order: number;
  assumption?: boolean;
}

/** A shift that lost its person (sick leave, approved absence) and waits for a replacement. */
export interface OpenShift {
  id: Id;
  versionId: Id;
  date: ISODate;
  code: string;
  post?: string;
  /** Person who dropped out. */
  fromPersonId: Id;
  reason: 'sick' | 'absence';
  absenceId?: Id;
  status: 'open' | 'filled' | 'cancelled';
  /** People who received the offer. */
  offeredTo: Id[];
  filledBy?: Id;
  createdAt: string;
  filledAt?: string;
}

/**
 * Unannounced sick leave reported by a person (or entered by the admin for them).
 * The schedule is not touched until the admin confirms; then the days become BS and the shifts get a replacement.
 */
export interface SickReport {
  id: Id;
  personId: Id;
  /** Person who entered the report (the person or the admin). */
  reportedBy: Id;
  from: ISODate;
  to: ISODate;
  /** The person's shifts in the period at the time of the report (the admin sees them with candidates). */
  shifts: { date: ISODate; code: string; post?: string }[];
  status: 'reported' | 'confirmed' | 'rejected';
  createdAt: string;
  decidedBy?: Id;
  decidedAt?: string;
  /** Reason of a rejection, or a note on confirmation. */
  decisionNote?: string;
  /** What the admin decided for every shift when confirming. */
  resolution?: { date: ISODate; code: string; outcome: 'replaced' | 'offered' | 'open' | 'closed'; replacementId?: Id; offeredTo?: Id[] }[];
}

/** All tables of the app. Add a table here, then it is available through db. */
export interface Tables {
  units: Unit;
  persons: Person;
  accounts: UserAccount;
  shiftTypes: ShiftType & { id: Id };
  coverageRules: CoverageRule;
  holidays: Holiday & { id: Id };
  periods: MonthPeriod & { id: Id };
  wishes: Wish;
  standingWishes: StandingWish;
  wishSubmissions: WishSubmission;
  versions: ScheduleVersion;
  assignments: Assignment;
  absences: Absence;
  swaps: SwapRequest;
  notifications: AppNotification;
  audit: AuditEntry;
  posts: WorkPost;
  openShifts: OpenShift;
  sickReports: SickReport;
  payslips: Payslip;
  requests: StaffRequest;
  timeAdjustments: TimeAdjustment;
  payRates: PayRates;
  monthConfirmations: MonthConfirmation;
  scheduleChat: ChatItem;
  messages: DirectMessage;
}

export type RequestType = 'leave' | 'sick' | 'childcare' | 'education' | 'shift_wish' | 'unavailable' | 'swap' | 'hours' | 'other';
export type RequestStatus = 'draft' | 'submitted' | 'in_review' | 'approved' | 'rejected' | 'cancelled';
/** A request of an employee that the administrator approves or rejects (Zahteve). */
export interface StaffRequest {
  id: Id;
  personId: Id;
  type: RequestType;
  from: ISODate;
  to: ISODate;
  description: string;
  status: RequestStatus;
  /** shift_wish: the wanted shift code. */
  shiftCode?: string;
  /** hours: correction of recorded hours (+/-) for the month of `from`. */
  hours?: number;
  /** Small attachment (e.g. a certificate) as a data URL, 1.5 MB at most. */
  attachmentName?: string;
  attachmentData?: string;
  /** Administrator's answer, shown to the requester. */
  adminComment?: string;
  decidedBy?: Id;
  decidedAt?: string;
  /** What approval wrote into the schedule or records (shown on the request). */
  applied?: string;
  createdAt: string;
  submittedAt?: string;
  updatedAt: string;
}
/** Manual correction of recorded hours for one person and month (administrator, or an approved request). */
export interface TimeAdjustment {
  id: Id;
  personId: Id;
  month: YearMonth;
  hours: number;
  note: string;
  enteredBy: Id;
  createdAt: string;
  requestId?: Id;
}
/** Adjustable rates of the informative pay calculation. One row, id 'default'. All values are assumptions until HR confirms them. */
export interface PayRates {
  id: Id;
  /** Gross hourly rate per staff category, EUR. */
  hourly: Record<PersonCategory, number>;
  /** Allowances in percent of the hourly rate. */
  overtimePct: number;
  nightPct: number;
  sundayPct: number;
  holidayPct: number;
  dutyPct: number;
  /** Standby (pripravljenost) is paid per hour, EUR. */
  standbyHourly: number;
}
/** The administrator confirmed the hours of a month; corrections are closed after that. */
export interface MonthConfirmation {
  id: Id;
  month: YearMonth;
  confirmedBy: Id;
  confirmedAt: string;
}
export interface PayslipDetails {
  /** Hours paid (fond ur, plačane ure), leave (dopust), public holidays (praznik), sick leave (bolniška), night work hours. */
  hours?: number; leaveHours?: number; holidayHours?: number; sickHours?: number; nightHours?: number;
  /** Days for which meal and travel allowance were paid. */
  mealDays?: number; travelDays?: number;
}
/** A payslip of one month, entered by hand, uploaded as PDF or imported by the Gmail skill. Personal: only its owner reads it. */
export interface Payslip {
  id: Id;
  personId: Id;
  month: YearMonth;
  /** Gross pay (bruto), net pay (neto, izplačilo), employee contributions, income tax advance (akontacija dohodnine). */
  gross: number;
  net: number;
  contributions: number;
  incomeTax: number;
  /** Allowances for nights, Sundays, holidays, on-call (included in gross). */
  allowances: number;
  /** Non-taxable reimbursements paid on top: travel (prevoz) and meals (prehrana). */
  travel: number;
  meal: number;
  /** Holiday allowance (regres) or other one-off payments included in gross. */
  oneOff: number;
  /** Untaxed payments on top of the pay that are part of the payout but not of gross (e.g. winter holiday allowance). */
  otherNet?: number;
  /** The amounts are an estimate (no payslip for the month yet), not read from a payslip. */
  estimated?: boolean;
  /** Hours and days as printed on the payslip; used by the check against the published schedule. All optional. */
  details?: PayslipDetails;
  note?: string;
  /** 'tax': not a payslip but the owner's income tax template of one year (`month` = `<year>-00`, amounts 0, values in `taxFields`). */
  kind?: 'tax';
  taxFields?: Record<string, string>;
  source: 'manual' | 'upload' | 'import';
  fileName?: string;
  /** PDF as data URL (kept small: 2.5 MB at most). */
  fileData?: string;
  createdAt: string;
}

/** A private message between two people. Only the sender and the recipient ever read it (not even the administrator). */
export interface DirectMessage {
  id: Id;
  fromId: Id;
  toId: Id;
  text: string;
  createdAt: string;
  /** Set by the recipient when they open the conversation. */
  readAt?: string;
  /** Emoji reactions: person id -> emoji (one per person; only the two participants). */
  reactions?: Record<Id, string>;
}

export type TableName = keyof Tables;

/**
 * Chat under a published schedule. One table, two kinds of row:
 * a comment (text) and a reaction (emoji). A reaction row has a deterministic id (`rx|target|emoji|person`),
 * so toggling it is an upsert/remove and two people never overwrite each other.
 */
export interface ChatItem {
  id: Id;
  kind: 'comment' | 'reaction';
  /** Thread the item belongs to: `YYYY-MM|BOARD`, e.g. `2027-01|EZB`. */
  scope: string;
  personId: Id;
  createdAt: string;
  /** comment: the text. */
  text?: string;
  /** comment: id of the comment this answers. */
  replyTo?: Id;
  /** reaction: a comment id, or the scope itself for a reaction to the schedule. */
  targetId?: Id;
  emoji?: string;
}
