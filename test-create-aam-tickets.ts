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

async function createTestTickets() {
  console.log('🎯 Creating test tickets in AAM (Helix Management)...\n');

  try {
    // 1. Verify project AAM
    console.log('1. Verifying project AAM...');
    const project = await axios.get(`${domain}/rest/api/3/project/AAM`, { headers });
    console.log(`✅ Project: ${project.data.name} (${project.data.key})`);
    console.log(`   ID: ${project.data.id}\n`);

    // 2. Get my account ID
    const me = await axios.get(`${domain}/rest/api/3/myself`, { headers });
    const myAccountId = me.data.accountId;
    console.log(`2. Account ID: ${myAccountId}\n`);

    // 3. Create test tickets
    const testTickets = [
      {
        customerName: 'Customer A',
        issue: 'Không thể đăng nhập hệ thống',
        priority: '2', // High
        teamPicId: '13097', // ASM_STM
        categoryId: '10998',
        ticketTypeId: '12997', // Lỗi hệ thống
      },
      {
        customerName: 'Customer B',
        issue: 'Lỗi hiển thị báo cáo dashboard',
        priority: '3', // Medium
        teamPicId: '13097',
        categoryId: '10998',
        ticketTypeId: '12997',
      },
      {
        customerName: 'Customer C',
        issue: 'Yêu cầu thêm tính năng export Excel',
        priority: '3', // Medium
        teamPicId: '13097',
        categoryId: '10998',
        ticketTypeId: '13000', // Yêu cầu tính năng
      },
    ];

    console.log('3. Creating tickets...\n');
    const created = [];

    for (let i = 0; i < testTickets.length; i++) {
      const ticket = testTickets[i];
      const now = new Date();
      const timeRaise = new Date(now.getTime() - (i * 30 * 60000)); // 30 min intervals
      const timeResponse = new Date(timeRaise.getTime() + 5 * 60000); // 5 min after raise

      const payload = {
        fields: {
          project: { key: 'AAM' },
          issuetype: { name: 'Task' },
          summary: `[Test] [${ticket.customerName}] [${ticket.issue}]`,
          description: {
            type: 'doc',
            version: 1,
            content: [
              {
                type: 'paragraph',
                content: [
                  {
                    type: 'text',
                    text: `Ticket test tự động tạo từ API\n\nKhách hàng: ${ticket.customerName}\nVấn đề: ${ticket.issue}`,
                  },
                ],
              },
            ],
          },
          priority: { id: ticket.priority },
          assignee: { id: myAccountId },
          reporter: { id: myAccountId },
          labels: ['test', 'api', 'automation'],
          
          // Custom fields
          customfield_12129: timeRaise.toISOString(), // Thời gian khách raise
          customfield_12131: timeResponse.toISOString(), // Thời gian nhận ticket
          customfield_12492: { id: ticket.teamPicId }, // Team PIC
          customfield_10998: { id: ticket.categoryId }, // Category
          customfield_12360: { id: ticket.ticketTypeId }, // Phân loại ticket
        },
      };

      try {
        const response = await axios.post(`${domain}/rest/api/3/issue`, payload, { headers });
        created.push(response.data);
        console.log(`✅ Ticket ${i + 1}: ${response.data.key}`);
        console.log(`   ${ticket.customerName} - ${ticket.issue}`);
        console.log(`   Priority: ${ticket.priority === '2' ? 'High' : 'Medium'}`);
        console.log(`   Time raised: ${timeRaise.toISOString()}`);
        console.log('');
      } catch (error: any) {
        console.error(`❌ Failed to create ticket ${i + 1}:`);
        console.error(error.response?.data || error.message);
        console.log('');
      }
    }

    // Summary
    console.log('='.repeat(60));
    console.log(`🎉 Created ${created.length}/${testTickets.length} test tickets!`);
    console.log('='.repeat(60));
    console.log('\n📝 View tickets at:');
    console.log(`https://gosmartlog.atlassian.net/jira/core/projects/AAM/list\n`);

    if (created.length > 0) {
      console.log('Ticket keys:');
      created.forEach((t) => console.log(`  - ${t.key}: ${t.self}`));
    }

  } catch (error: any) {
    console.error('❌ Error:', error.response?.data || error.message);
  }
}

createTestTickets();
