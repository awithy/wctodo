const pacificHour = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles',
  hour: 'numeric',
  hourCycle: 'h23',
});

/** Quiet hours start at 10 p.m. Pacific and end at 7 a.m., including across DST changes. */
export function isNotificationQuietHours(now: Date): boolean {
  const hour = Number(pacificHour.format(now));
  return hour >= 22 || hour < 7;
}
