-- CreateTable
CREATE TABLE "chatwoot_contacts" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "organization_id" UUID NOT NULL,
    "chatwoot_contact_id" TEXT NOT NULL,
    "chatwoot_inbox_id" TEXT NOT NULL,
    "chatwoot_source_id" TEXT,
    "pubsub_token" TEXT,
    "external_id" TEXT,
    "name" TEXT,
    "email" TEXT,
    "phone_number" TEXT,
    "avatar_url" TEXT,
    "custom_attributes" JSONB NOT NULL DEFAULT '{}',
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "chatwoot_contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chatwoot_conversations" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "organization_id" UUID NOT NULL,
    "contact_id" UUID NOT NULL,
    "chatwoot_conversation_id" TEXT NOT NULL,
    "chatwoot_inbox_id" TEXT NOT NULL,
    "chatwoot_account_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "assignee_id" TEXT,
    "team_id" TEXT,
    "priority" TEXT,
    "first_message_at" TIMESTAMPTZ,
    "last_message_at" TIMESTAMPTZ,
    "resolved_at" TIMESTAMPTZ,
    "snoozed_until" TIMESTAMPTZ,
    "ai_handled_count" INTEGER NOT NULL DEFAULT 0,
    "ai_confidence_avg" DOUBLE PRECISION,
    "human_takeover_count" INTEGER NOT NULL DEFAULT 0,
    "custom_attributes" JSONB NOT NULL DEFAULT '{}',
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "chatwoot_conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chatwoot_messages" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "conversation_id" UUID NOT NULL,
    "chatwoot_message_id" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "message_type" TEXT NOT NULL,
    "content_type" TEXT,
    "private" BOOLEAN NOT NULL DEFAULT false,
    "sender_type" TEXT NOT NULL,
    "sender_id" TEXT,
    "sender_name" TEXT,
    "ai_generated" BOOLEAN NOT NULL DEFAULT false,
    "ai_confidence" DOUBLE PRECISION,
    "ai_model" TEXT,
    "kb_sources" UUID[],
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "external_source_ids" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chatwoot_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attachments" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "message_id" UUID NOT NULL,
    "file_name" TEXT NOT NULL,
    "file_type" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "file_size" INTEGER NOT NULL,
    "file_url" TEXT NOT NULL,
    "thumbnail_url" TEXT,
    "file_data" BYTEA,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attachments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "chatwoot_contacts_organization_id_idx" ON "chatwoot_contacts"("organization_id");

-- CreateIndex
CREATE INDEX "chatwoot_contacts_chatwoot_contact_id_idx" ON "chatwoot_contacts"("chatwoot_contact_id");

-- CreateIndex
CREATE INDEX "chatwoot_contacts_external_id_idx" ON "chatwoot_contacts"("external_id");

-- CreateIndex
CREATE UNIQUE INDEX "chatwoot_contacts_chatwoot_contact_id_chatwoot_inbox_id_key" ON "chatwoot_contacts"("chatwoot_contact_id", "chatwoot_inbox_id");

-- CreateIndex
CREATE UNIQUE INDEX "chatwoot_contacts_organization_id_external_id_key" ON "chatwoot_contacts"("organization_id", "external_id");

-- CreateIndex
CREATE INDEX "chatwoot_conversations_organization_id_idx" ON "chatwoot_conversations"("organization_id");

-- CreateIndex
CREATE INDEX "chatwoot_conversations_contact_id_idx" ON "chatwoot_conversations"("contact_id");

-- CreateIndex
CREATE INDEX "chatwoot_conversations_chatwoot_conversation_id_idx" ON "chatwoot_conversations"("chatwoot_conversation_id");

-- CreateIndex
CREATE INDEX "chatwoot_conversations_status_idx" ON "chatwoot_conversations"("status");

-- CreateIndex
CREATE INDEX "chatwoot_conversations_last_message_at_idx" ON "chatwoot_conversations"("last_message_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "chatwoot_conversations_chatwoot_conversation_id_key" ON "chatwoot_conversations"("chatwoot_conversation_id");

-- CreateIndex
CREATE INDEX "chatwoot_messages_conversation_id_idx" ON "chatwoot_messages"("conversation_id");

-- CreateIndex
CREATE INDEX "chatwoot_messages_chatwoot_message_id_idx" ON "chatwoot_messages"("chatwoot_message_id");

-- CreateIndex
CREATE INDEX "chatwoot_messages_created_at_idx" ON "chatwoot_messages"("created_at" DESC);

-- CreateIndex
CREATE INDEX "chatwoot_messages_sender_type_idx" ON "chatwoot_messages"("sender_type");

-- CreateIndex
CREATE UNIQUE INDEX "chatwoot_messages_chatwoot_message_id_key" ON "chatwoot_messages"("chatwoot_message_id");

-- CreateIndex
CREATE INDEX "attachments_message_id_idx" ON "attachments"("message_id");

-- CreateIndex
CREATE INDEX "attachments_file_type_idx" ON "attachments"("file_type");

-- AddForeignKey
ALTER TABLE "chatwoot_contacts" ADD CONSTRAINT "chatwoot_contacts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chatwoot_conversations" ADD CONSTRAINT "chatwoot_conversations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chatwoot_conversations" ADD CONSTRAINT "chatwoot_conversations_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "chatwoot_contacts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chatwoot_messages" ADD CONSTRAINT "chatwoot_messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "chatwoot_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "chatwoot_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
