// Seed script for Multi-tenant AI Chatbot database
// Creates test organization with sample data

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Seeding database...\n');

  // Check if data already exists
  const existingOrgs = await prisma.organization.count();
  if (existingOrgs > 0) {
    console.log(`⚠️  Database already has ${existingOrgs} organizations`);
    console.log('   Skipping seed to avoid duplicates\n');
    console.log('   Run: npx prisma migrate reset (to clear and reseed)');
    return;
  }

  // Create test organization
  console.log('📦 Creating test organization...');
  const org = await prisma.organization.create({
    data: {
      name: 'Test Company A',
      slug: 'test-company-a',
      groupPattern: '[Test Company A]',
      settings: {
        notionDatabases: [],
        timezone: 'Asia/Saigon',
        jira_project_id: 'TEST-001',
        systems: ['STM', 'SWM'],
        zalo_oa_enabled: true,
      },
      subscriptionTier: 'basic',
    },
  });
  console.log(`   ✅ ${org.name} (${org.slug})`);

  // Create departments
  console.log('\n📁 Creating departments...');
  const marketing = await prisma.department.create({
    data: {
      organizationId: org.id,
      name: 'Marketing',
      slug: 'marketing',
      settings: {
        function: 'marketing',
        region: null,
      },
    },
  });
  console.log(`   ✅ ${marketing.name}`);

  const support = await prisma.department.create({
    data: {
      organizationId: org.id,
      name: 'Customer Support',
      slug: 'customer-support',
      settings: {
        function: 'system_support',
        region: 'MB',
        zalo_group_id: 'test-group-001',
      },
    },
  });
  console.log(`   ✅ ${support.name}`);

  const sales = await prisma.department.create({
    data: {
      organizationId: org.id,
      name: 'Sales',
      slug: 'sales',
      settings: {
        function: 'general_support',
        region: null,
      },
    },
  });
  console.log(`   ✅ ${sales.name}`);

  // Create users
  console.log('\n👥 Creating users...');
  const admin = await prisma.user.create({
    data: {
      organizationId: org.id,
      email: 'admin@test-company-a.com',
      fullName: 'Admin User',
      role: 'admin',
      settings: {
        jira_user_id: 'admin-jira-001',
      },
    },
  });
  console.log(`   ✅ ${admin.fullName} (${admin.role})`);

  const agent1 = await prisma.user.create({
    data: {
      organizationId: org.id,
      departmentId: support.id,
      email: 'agent1@test-company-a.com',
      fullName: 'Support Agent 1',
      role: 'agent',
      chatwootAgentId: 'cw-agent-001',
    },
  });
  console.log(`   ✅ ${agent1.fullName} (${agent1.role})`);

  const agent2 = await prisma.user.create({
    data: {
      organizationId: org.id,
      departmentId: support.id,
      email: 'agent2@test-company-a.com',
      fullName: 'Support Agent 2',
      role: 'agent',
      chatwootAgentId: 'cw-agent-002',
    },
  });
  console.log(`   ✅ ${agent2.fullName} (${agent2.role})`);

  // Create SLA policy
  console.log('\n⏱️  Creating SLA policy...');
  const slaPolicy = await prisma.slaPolicy.create({
    data: {
      organizationId: org.id,
      name: 'Standard Policy',
      isDefault: true,
      frtCritical: 5,
      frtHigh: 15,
      frtMedium: 60,
      frtLow: 240,
      rtCritical: 120,
      rtHigh: 240,
      rtMedium: 1440,
      rtLow: 2880,
      agentResponseTime: 10,
      businessHours: {
        enabled: true,
        timezone: 'Asia/Saigon',
        schedule: {
          monday: { start: '08:00', end: '17:00' },
          tuesday: { start: '08:00', end: '17:00' },
          wednesday: { start: '08:00', end: '17:00' },
          thursday: { start: '08:00', end: '17:00' },
          friday: { start: '08:00', end: '17:00' },
          saturday: null,
          sunday: null,
        },
      },
      autoEscalateBeforeBreach: true,
      escalateBufferMinutes: 30,
    },
  });
  console.log(`   ✅ ${slaPolicy.name}`);
  console.log(
    `      - FRT: ${slaPolicy.frtCritical}/${slaPolicy.frtHigh}/${slaPolicy.frtMedium}/${slaPolicy.frtLow} minutes`,
  );
  console.log(
    `      - RT: ${slaPolicy.rtCritical}/${slaPolicy.rtHigh}/${slaPolicy.rtMedium}/${slaPolicy.rtLow} minutes`,
  );

  // Create sample knowledge base entries
  console.log('\n📚 Creating sample knowledge base...');
  const kb1 = await prisma.knowledgeBase.create({
    data: {
      organizationId: org.id,
      departmentId: null, // Shared org KB
      title: 'Cách đặt hàng trên hệ thống',
      content:
        'Để đặt hàng trên hệ thống, bạn cần: 1. Đăng nhập vào tài khoản, 2. Chọn sản phẩm cần mua, 3. Thêm vào giỏ hàng, 4. Xác nhận đơn hàng và thanh toán.',
      contentType: 'text',
      language: 'vi',
      contentChunks: [
        'Để đặt hàng trên hệ thống, bạn cần đăng nhập vào tài khoản',
        'Chọn sản phẩm cần mua và thêm vào giỏ hàng',
        'Xác nhận đơn hàng và thanh toán',
      ],
      category: 'ordering',
      tags: ['đặt hàng', 'hướng dẫn', 'thanh toán'],
      sourceType: 'manual',
      visibility: 'organization',
      allowedRoles: ['admin', 'agent', 'viewer'],
      processingStatus: 'draft',
      isActive: true,
    },
  });
  console.log(`   ✅ ${kb1.title}`);

  const kb2 = await prisma.knowledgeBase.create({
    data: {
      organizationId: org.id,
      departmentId: support.id, // Department-specific KB
      title: 'Xử lý khiếu nại khách hàng',
      content:
        'Khi nhận được khiếu nại từ khách hàng: 1. Lắng nghe và ghi nhận vấn đề, 2. Xin lỗi và thể hiện sự đồng cảm, 3. Đề xuất giải pháp cụ thể, 4. Theo dõi và cập nhật tiến độ xử lý.',
      contentType: 'text',
      language: 'vi',
      contentChunks: [
        'Khi nhận được khiếu nại từ khách hàng, lắng nghe và ghi nhận vấn đề',
        'Xin lỗi và thể hiện sự đồng cảm với khách hàng',
        'Đề xuất giải pháp cụ thể và theo dõi tiến độ xử lý',
      ],
      category: 'support',
      tags: ['khiếu nại', 'xử lý', 'customer service'],
      sourceType: 'manual',
      visibility: 'department',
      allowedRoles: ['admin', 'agent'],
      processingStatus: 'draft',
      isActive: true,
    },
  });
  console.log(`   ✅ ${kb2.title}`);

  // Create sample conversation
  console.log('\n💬 Creating sample conversation...');
  const conversation = await prisma.conversation.create({
    data: {
      organizationId: org.id,
      departmentId: support.id,
      customerPhone: '+84901234567',
      customerName: 'Nguyễn Văn A',
      customerId: 'customer-001',
      chatwootConversationId: 'cw-conv-001',
      chatwootInboxId: 'inbox-001',
      status: 'active',
      assignedTo: agent1.id,
    },
  });
  console.log(`   ✅ Conversation with ${conversation.customerName}`);

  // Create SLA tracking for conversation
  await prisma.slaTracking.create({
    data: {
      conversationId: conversation.id,
      organizationId: org.id,
      slaPolicyId: slaPolicy.id,
      priority: 'medium',
      createdAt: new Date(),
    },
  });
  console.log(`   ✅ SLA tracking enabled`);

  // Create sample messages
  const customerMsg = await prisma.message.create({
    data: {
      conversationId: conversation.id,
      content: 'Xin chào, tôi muốn hỏi về đơn hàng của mình',
      messageType: 'incoming',
      senderType: 'customer',
      chatwootMessageId: 'msg-001',
    },
  });
  console.log(`   ✅ Customer message created`);

  const botMsg = await prisma.message.create({
    data: {
      conversationId: conversation.id,
      content:
        'Xin chào! Tôi có thể giúp bạn kiểm tra đơn hàng. Vui lòng cung cấp mã đơn hàng của bạn.',
      messageType: 'outgoing',
      senderType: 'bot',
      aiGenerated: true,
      aiConfidence: 0.92,
      kbSources: [kb1.id],
      chatwootMessageId: 'msg-002',
    },
  });
  console.log(`   ✅ Bot response created`);

  // Summary
  console.log('\n\n📊 Seed Summary:');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log(`Organizations:      1`);
  console.log(`Departments:        3`);
  console.log(`Users:              3 (1 admin, 2 agents)`);
  console.log(`SLA Policies:       1`);
  console.log(`Knowledge Base:     2 entries`);
  console.log(`Conversations:      1`);
  console.log(`Messages:           2`);
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('');
  console.log('✅ Seed completed successfully!');
  console.log('');
  console.log('🔑 Test credentials:');
  console.log(`   Admin: ${admin.email}`);
  console.log(`   Agent 1: ${agent1.email}`);
  console.log(`   Agent 2: ${agent2.email}`);
  console.log('');
  console.log('🔗 Organization:');
  console.log(`   Name: ${org.name}`);
  console.log(`   Slug: ${org.slug}`);
  console.log(`   ID: ${org.id}`);
  console.log('');
}

main()
  .catch((e) => {
    console.error('❌ Seed failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
