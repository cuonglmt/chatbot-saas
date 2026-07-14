-- Group routing: map a Zalo group → the Jira PIC (assignee) + ASM that should own its
-- auto-created tickets. Fixes the previous behaviour where every auto ticket was assigned the
-- single JIRA_DEFAULT_PIC_ID regardless of which customer group it came from. Admin-editable.

-- CreateTable
CREATE TABLE "group_routings" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "organization_id" UUID NOT NULL,
    "zalo_group_id" TEXT NOT NULL,
    "group_name" TEXT,
    "system" TEXT,
    "jira_pic_id" TEXT,
    "asm_user_id" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "group_routings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "group_routings_zalo_group_id_key" ON "group_routings"("zalo_group_id");

-- CreateIndex
CREATE INDEX "group_routings_organization_id_idx" ON "group_routings"("organization_id");

-- CreateIndex
CREATE INDEX "group_routings_zalo_group_id_idx" ON "group_routings"("zalo_group_id");

-- AddForeignKey
ALTER TABLE "group_routings" ADD CONSTRAINT "group_routings_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_routings" ADD CONSTRAINT "group_routings_asm_user_id_fkey" FOREIGN KEY ("asm_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
