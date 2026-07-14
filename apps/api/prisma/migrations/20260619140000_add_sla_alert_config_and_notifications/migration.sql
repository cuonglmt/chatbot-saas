-- SLA setup: customizable alert thresholds on SlaPolicy + in-app notifications.
-- Backward compatible: new columns have defaults; existing policies keep current behaviour
-- (empty alert_config → schema defaults resolved in code; alerts_enabled defaults true).

-- AlterTable: SlaPolicy — add customizable alert config + master enable flag
ALTER TABLE "sla_policies"
  ADD COLUMN "alert_config" JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN "alerts_enabled" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable: in-app notifications
CREATE TABLE "notifications" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "organization_id" UUID NOT NULL,
    "user_id" UUID,
    "type" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'warning',
    "title" TEXT NOT NULL,
    "body" TEXT,
    "entity_type" TEXT,
    "entity_id" UUID,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "read_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "notifications_organization_id_user_id_read_at_idx" ON "notifications"("organization_id", "user_id", "read_at");

-- CreateIndex
CREATE INDEX "notifications_entity_type_entity_id_idx" ON "notifications"("entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "notifications_created_at_idx" ON "notifications"("created_at" DESC);

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- NOTE: Org isolation is enforced at the application layer (NotificationsService always filters by
-- organization_id + user). RLS for this table will be added in the canonical RLS migration
-- (see docs/rls-design.md), consistent with the "problems" table precedent.
