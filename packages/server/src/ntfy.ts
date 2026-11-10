export interface NtfyMessage {
  title: string;
  message: string;
  /** 1 (min) to 5 (max). */
  priority: number;
  tags?: string[];
  click?: string;
}

export type NotificationSender = (msg: NtfyMessage) => Promise<void>;

export function createNtfySender(opts: {
  url: string;
  topic: string;
  token?: string;
}): NotificationSender {
  return async (msg) => {
    const res = await fetch(opts.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      },
      body: JSON.stringify({ topic: opts.topic, ...msg }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`ntfy responded ${res.status}: ${body.slice(0, 200)}`);
    }
  };
}
