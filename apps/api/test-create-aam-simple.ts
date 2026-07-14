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

async function createSimpleTickets() {
  console.log('🎯 Creating simple test tickets in AAM (Helix Management)...\n');

  try {
    // Get my account ID
    const me = await axios.get(`${domain}/rest/api/3/myself`, { headers });
    const myAccountId = me.data.accountId;
    console.log(`Account: ${me.data.displayName} (${myAccountId})\n`);

    // Test tickets
    const tickets = [
      {
        customerName: 'ABC Company',
        issue: 'Không thể đăng nhập hệ thống Helix',
        description:
          'Khách hàng ABC Company báo cáo không thể đăng nhập vào hệ thống Helix từ sáng nay. Cần kiểm tra tài khoản và quyền truy cập.',
        priority: '2', // High
      },
      {
        customerName: 'XYZ Corporation',
        issue: 'Lỗi hiển thị dashboard Analytics',
        description:
          'Dashboard Analytics không hiển thị dữ liệu real-time. Khách hàng XYZ Corporation cần hỗ trợ gấp.',
        priority: '2', // High
      },
      {
        customerName: 'Tech Solutions Ltd',
        issue: 'Yêu cầu export báo cáo Excel',
        description:
          'Khách hàng Tech Solutions Ltd yêu cầu thêm chức năng export báo cáo tháng ra file Excel.',
        priority: '3', // Medium
      },
      {
        customerName: 'Smart Logistics Inc',
        issue: 'Cấu hình webhook integration',
        description:
          'Cần hỗ trợ Smart Logistics Inc cấu hình webhook để tích hợp với hệ thống WMS của họ.',
        priority: '3', // Medium
      },
      {
        customerName: 'Digital Services Co',
        issue: 'Hướng dẫn sử dụng API documentation',
        description:
          'Digital Services Co cần hướng dẫn chi tiết về cách sử dụng Helix API để tích hợp với ứng dụng của họ.',
        priority: '4', // Low
      },
    ];

    console.log(`Creating ${tickets.length} test tickets...\n`);
    const created = [];

    for (let i = 0; i < tickets.length; i++) {
      const ticket = tickets[i];

      const payload = {
        fields: {
          project: { key: 'AAM' },
          issuetype: { name: 'Task' },
          summary: `[Test API] [${ticket.customerName}] ${ticket.issue}`,
          description: {
            type: 'doc',
            version: 1,
            content: [
              {
                type: 'paragraph',
                content: [
                  {
                    type: 'text',
                    text: ticket.description,
                  },
                ],
              },
            ],
          },
          priority: { id: ticket.priority },
          assignee: { id: myAccountId },
          labels: ['test-api', 'automation', 'helix-management'],
        },
      };

      try {
        const response = await axios.post(`${domain}/rest/api/3/issue`, payload, { headers });
        created.push(response.data);

        console.log(`✅ Ticket ${i + 1}/${tickets.length}: ${response.data.key}`);
        console.log(`   Customer: ${ticket.customerName}`);
        console.log(`   Issue: ${ticket.issue}`);
        console.log(
          `   Priority: ${ticket.priority === '2' ? 'High' : ticket.priority === '3' ? 'Medium' : 'Low'}`,
        );
        console.log(`   URL: ${response.data.self}`);
        console.log('');

        // Small delay to avoid rate limiting
        await new Promise((resolve) => setTimeout(resolve, 500));
      } catch (error: any) {
        console.error(`❌ Failed ticket ${i + 1}:`);
        if (error.response?.data) {
          console.error(JSON.stringify(error.response.data, null, 2));
        } else {
          console.error(error.message);
        }
        console.log('');
      }
    }

    // Summary
    console.log('='.repeat(70));
    console.log(`🎉 Successfully created ${created.length}/${tickets.length} test tickets!`);
    console.log('='.repeat(70));
    console.log('\n📋 Ticket Keys:');
    created.forEach((t, i) => {
      console.log(`   ${i + 1}. ${t.key} - ${tickets[i].customerName}`);
    });

    console.log('\n🔗 View all tickets:');
    console.log('   https://gosmartlog.atlassian.net/jira/core/projects/AAM/list');
    console.log('');
  } catch (error: any) {
    console.error('❌ Error:', error.response?.data || error.message);
  }
}

createSimpleTickets();
