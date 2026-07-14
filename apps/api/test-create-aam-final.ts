import axios from 'axios';
import * as dotenv from 'dotenv';
import * as path from 'path';

dotenv.config({ path: path.join(__dirname, '.env') });

const domain = process.env.JIRA_DOMAIN || '';
const email = process.env.JIRA_EMAIL || '';
const apiToken = process.env.JIRA_API_TOKEN || '';
const auth = Buffer.from(`${email}:${apiToken}`).toString('base64');
const headers = {
  Authorization: `Basic ${auth}`,
  'Content-Type': 'application/json',
  Accept: 'application/json',
};

async function createFinalTickets() {
  console.log('🎯 Creating test tickets in AAM (Helix Management)...\n');

  try {
    const me = await axios.get(`${domain}/rest/api/3/myself`, { headers });
    const myAccountId = me.data.accountId;
    console.log(`Account: ${me.data.displayName}\n`);

    const tickets = [
      {
        customer: 'ABC Company',
        issue: 'Không thể đăng nhập hệ thống Helix',
        description:
          'Khách hàng ABC Company báo cáo không thể đăng nhập vào hệ thống Helix từ sáng nay.',
        priority: '2',
        daysToComplete: 1,
      },
      {
        customer: 'XYZ Corporation',
        issue: 'Lỗi hiển thị dashboard Analytics',
        description: 'Dashboard Analytics không hiển thị dữ liệu real-time.',
        priority: '2',
        daysToComplete: 2,
      },
      {
        customer: 'Tech Solutions Ltd',
        issue: 'Yêu cầu export báo cáo Excel',
        description: 'Khách hàng yêu cầu thêm chức năng export báo cáo ra Excel.',
        priority: '3',
        daysToComplete: 7,
      },
      {
        customer: 'Smart Logistics Inc',
        issue: 'Cấu hình webhook integration',
        description: 'Cần hỗ trợ cấu hình webhook tích hợp với WMS.',
        priority: '3',
        daysToComplete: 5,
      },
      {
        customer: 'Digital Services Co',
        issue: 'Hướng dẫn API documentation',
        description: 'Cần hướng dẫn sử dụng Helix API.',
        priority: '4',
        daysToComplete: 3,
      },
    ];

    console.log(`Creating ${tickets.length} tickets...\n`);
    const created = [];

    for (let i = 0; i < tickets.length; i++) {
      const ticket = tickets[i];
      const startDate = new Date();
      const dueDate = new Date(startDate.getTime() + ticket.daysToComplete * 24 * 60 * 60 * 1000);

      const payload = {
        fields: {
          project: { key: 'AAM' },
          issuetype: { name: 'Task' },
          summary: `[Test API] [${ticket.customer}] ${ticket.issue}`,
          description: {
            type: 'doc',
            version: 1,
            content: [{ type: 'paragraph', content: [{ type: 'text', text: ticket.description }] }],
          },
          priority: { id: ticket.priority },
          assignee: { id: myAccountId },
          labels: ['test-api', 'automation'],
          customfield_10823: startDate.toISOString().split('T')[0], // Start date (YYYY-MM-DD)
          duedate: dueDate.toISOString().split('T')[0], // Due date (YYYY-MM-DD)
        },
      };

      try {
        const response = await axios.post(`${domain}/rest/api/3/issue`, payload, { headers });
        created.push(response.data);

        console.log(`✅ ${i + 1}/${tickets.length}: ${response.data.key}`);
        console.log(`   ${ticket.customer} - ${ticket.issue}`);
        console.log(
          `   Priority: ${ticket.priority === '2' ? 'High' : ticket.priority === '3' ? 'Medium' : 'Low'}`,
        );
        console.log(
          `   Due: ${dueDate.toISOString().split('T')[0]} (${ticket.daysToComplete} days)`,
        );
        console.log('');

        await new Promise((resolve) => setTimeout(resolve, 500));
      } catch (error: any) {
        console.error(`❌ Failed ${i + 1}:`, error.response?.data || error.message);
      }
    }

    console.log('='.repeat(70));
    console.log(`🎉 Created ${created.length}/${tickets.length} tickets successfully!`);
    console.log('='.repeat(70));
    console.log('\n📋 Ticket Keys:');
    created.forEach((t, i) => console.log(`   ${i + 1}. ${t.key}`));
    console.log('\n🔗 https://gosmartlog.atlassian.net/jira/core/projects/AAM/list\n');
  } catch (error: any) {
    console.error('❌ Error:', error.response?.data || error.message);
  }
}

createFinalTickets();
