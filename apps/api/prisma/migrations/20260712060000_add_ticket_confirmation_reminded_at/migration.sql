-- Follow-up nudge tracking for pending ticket-confirmation asks:
-- reminded_at is stamped when the single 30-min follow-up is sent; a still-unanswered ask is
-- expired ~15 min after that. Additive, nullable — safe.
ALTER TABLE "ticket_confirmations" ADD COLUMN "reminded_at" TIMESTAMPTZ;
