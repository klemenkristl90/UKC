// Notification preferences of a person (M9): which events, over which channel, and quiet hours.
// Pure helpers; the notification sender (other module) can call shouldNotify().

export type NotificationEvent =
  | 'wish_deadline'
  | 'schedule_published'
  | 'my_shift_changed'
  | 'swap_request'
  | 'urgent_cover'
  | 'request_decided';

export type NotificationChannel = 'push' | 'email';

export interface NotificationPrefs {
  events: Partial<Record<NotificationEvent, Partial<Record<NotificationChannel, boolean>>>>;
  /** SMS only for urgent cover offers. */
  smsUrgent: boolean;
  quietEnabled: boolean;
  /** 'HH:MM'; the range may cross midnight (22:00–07:00). */
  quietFrom: string;
  quietTo: string;
}

export const NOTIFICATION_EVENTS: { id: NotificationEvent; label: string; urgent?: boolean }[] = [
  { id: 'wish_deadline', label: 'Rok za oddajo želja' },
  { id: 'schedule_published', label: 'Objava urnika' },
  { id: 'my_shift_changed', label: 'Sprememba moje izmene' },
  { id: 'swap_request', label: 'Prošnja za menjavo' },
  { id: 'urgent_cover', label: 'Ponudba nujne zamenjave', urgent: true },
  { id: 'request_decided', label: 'Odobritev ali zavrnitev moje prošnje' },
];

export const NOTIFICATION_CHANNELS: { id: NotificationChannel; label: string }[] = [
  { id: 'push', label: 'Potisno' },
  { id: 'email', label: 'E-pošta' },
];

/** Defaults: everything on, quiet hours 22:00–07:00 off. Assumption, adjustable per person. */
export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  events: {},
  smsUrgent: false,
  quietEnabled: false,
  quietFrom: '22:00',
  quietTo: '07:00',
};

export function effectivePrefs(prefs: NotificationPrefs | undefined): NotificationPrefs {
  return { ...DEFAULT_NOTIFICATION_PREFS, ...prefs, events: { ...prefs?.events } };
}

/** A channel is on unless the person switched it off. */
export function channelEnabled(prefs: NotificationPrefs | undefined, event: NotificationEvent, channel: NotificationChannel): boolean {
  return prefs?.events?.[event]?.[channel] ?? true;
}

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + (m || 0);
};

/** Is 'HH:MM' inside the quiet range? Start inclusive, end exclusive; equal bounds = never quiet. */
export function inQuietHours(prefs: NotificationPrefs | undefined, time: string): boolean {
  const p = effectivePrefs(prefs);
  if (!p.quietEnabled) return false;
  const from = minutes(p.quietFrom), to = minutes(p.quietTo), t = minutes(time);
  if (from === to) return false;
  return from < to ? t >= from && t < to : t >= from || t < to;
}

/**
 * Should a notification go out now over this channel?
 * Urgent events (cover offers) ignore quiet hours.
 */
export function shouldNotify(prefs: NotificationPrefs | undefined, event: NotificationEvent, channel: NotificationChannel, time: string): boolean {
  if (!channelEnabled(prefs, event, channel)) return false;
  const urgent = NOTIFICATION_EVENTS.find((e) => e.id === event)?.urgent;
  return urgent || !inQuietHours(prefs, time);
}
