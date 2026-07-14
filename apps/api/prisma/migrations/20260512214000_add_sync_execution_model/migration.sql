-- CreateTable
CREATE TABLE "sync_executions" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "organization_id" UUID NOT NULL,
    "status" TEXT NOT NULL,
    "started_at" TIMESTAMPTZ NOT NULL,
    "completed_at" TIMESTAMPTZ,
    "duration_ms" INTEGER,
    "conversations_sync" INTEGER NOT NULL DEFAULT 0,
    "messages_sync" INTEGER NOT NULL DEFAULT 0,
    "errors" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sync_executions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sync_executions_organization_id_idx" ON "sync_executions"("organization_id");

-- CreateIndex
CREATE INDEX "sync_executions_status_idx" ON "sync_executions"("status");

-- CreateIndex
CREATE INDEX "sync_executions_started_at_idx" ON "sync_executions"("started_at" DESC);
