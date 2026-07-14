-- Shadow-eval of AI drafts: agents grade each orchestrator run's draft reply.
-- Separate from orchestrator_traces (immutable log) — reviews are mutable human
-- input, upserted by trace_id.
CREATE TABLE "ai_draft_reviews" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "organization_id" UUID NOT NULL,
    "trace_id" UUID NOT NULL,
    "chatwoot_conversation_id" INTEGER,
    "inbox_id" INTEGER,
    "confidence" DOUBLE PRECISION NOT NULL,
    "delivery_action" TEXT NOT NULL,
    "grade" TEXT NOT NULL,
    "note" TEXT,
    "reviewed_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "ai_draft_reviews_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ai_draft_reviews_trace_id_key" ON "ai_draft_reviews"("trace_id");

CREATE INDEX "ai_draft_reviews_organization_id_created_at_idx" ON "ai_draft_reviews"("organization_id", "created_at");

ALTER TABLE "ai_draft_reviews" ADD CONSTRAINT "ai_draft_reviews_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
