-- CreateTable
CREATE TABLE "jira_tickets" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "organization_id" UUID NOT NULL,
    "conversation_id" UUID,
    "jira_issue_key" TEXT NOT NULL,
    "jira_issue_id" TEXT,
    "customer_name" TEXT NOT NULL,
    "customer_id_jira" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "description" TEXT,
    "priority" TEXT NOT NULL,
    "issue_type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "pic_id_jira" TEXT NOT NULL,
    "assignee_id" UUID,
    "time_raised" TIMESTAMPTZ NOT NULL,
    "time_response" TIMESTAMPTZ,
    "time_completed" TIMESTAMPTZ,
    "is_duplicate" BOOLEAN NOT NULL DEFAULT false,
    "duplicate_of" UUID,
    "metadata" JSONB DEFAULT '{}',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "jira_tickets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "jira_tickets_organization_id_idx" ON "jira_tickets"("organization_id");

-- CreateIndex
CREATE INDEX "jira_tickets_conversation_id_idx" ON "jira_tickets"("conversation_id");

-- CreateIndex
CREATE INDEX "jira_tickets_jira_issue_key_idx" ON "jira_tickets"("jira_issue_key");

-- CreateIndex
CREATE INDEX "jira_tickets_time_raised_idx" ON "jira_tickets"("time_raised");

-- AddForeignKey
ALTER TABLE "jira_tickets" ADD CONSTRAINT "jira_tickets_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "jira_tickets" ADD CONSTRAINT "jira_tickets_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "jira_tickets" ADD CONSTRAINT "jira_tickets_assignee_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
