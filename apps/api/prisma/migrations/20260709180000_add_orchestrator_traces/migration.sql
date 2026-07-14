-- Durable orchestrator run traces (the in-memory monitor ring buffer does not
-- survive restarts). Feeds daily replied/escalated/llm_failure stats and the
-- AI-draft shadow-eval review queue.
CREATE TABLE "orchestrator_traces" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "organization_id" UUID NOT NULL,
    "ts" TIMESTAMPTZ NOT NULL,
    "mode" TEXT NOT NULL,
    "conversation_db_id" UUID,
    "chatwoot_conversation_id" INTEGER,
    "inbox_id" INTEGER,
    "customer_name" TEXT NOT NULL,
    "delivery_action" TEXT,
    "delivery_reason" TEXT,
    "auto_reply" BOOLEAN,
    "confidence" DOUBLE PRECISION,
    "input_messages" JSONB NOT NULL,
    "segmentation" JSONB NOT NULL,
    "steps" JSONB NOT NULL,
    "aggregated_reply" TEXT NOT NULL,
    "duration_ms" INTEGER NOT NULL,
    "error" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "orchestrator_traces_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "orchestrator_traces_organization_id_ts_idx" ON "orchestrator_traces"("organization_id", "ts");

CREATE INDEX "orchestrator_traces_ts_idx" ON "orchestrator_traces"("ts");

CREATE INDEX "orchestrator_traces_organization_id_delivery_action_ts_idx" ON "orchestrator_traces"("organization_id", "delivery_action", "ts");

ALTER TABLE "orchestrator_traces" ADD CONSTRAINT "orchestrator_traces_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
