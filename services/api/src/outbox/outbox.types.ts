export const DOMAIN_EVENTS_QUEUE = 'domain-events';
export const OUTBOX_EVENT_JOB = 'outbox.event.v1';
export const OUTBOX_SESSION_EXPIRY_EVENT = 'auth.sessions.expire.v1';

export interface OutboxJobData {
  eventId: string;
}

export interface OutboxEventSnapshot {
  id: string;
  eventKey: string;
  eventType: string;
  payload: Record<string, unknown>;
  attempts: number;
  enqueuedAt: Date | null;
  processedAt: Date | null;
  deadLetteredAt: Date | null;
}
