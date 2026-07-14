const crypto = require('crypto');

// Webhook secret for testing (from .env or use test value)
const WEBHOOK_SECRET = process.env.CHATWOOT_WEBHOOK_SECRET || 'test-webhook-secret';

// Sample organization IDs for testing
const ORG_IDS = [
  'b915f325-e35b-4b54-b4f3-008844619eae',
  'ca71fce2-9c05-4c6f-b99d-48ddd1f92ef8',
  'acc9bb54-7ed8-437a-9da8-ac4d602cf4a8',
];

// Sample inbox IDs
const INBOX_IDS = [10, 11, 12, 2, 3, 4, 6, 7, 13];

// Message templates
const MESSAGE_TEMPLATES = [
  'Xin chào, tôi cần hỗ trợ về sản phẩm',
  'Làm sao để đăng ký dịch vụ?',
  'Tôi muốn hủy đơn hàng',
  'Có chương trình khuyến mãi nào không?',
  'Sản phẩm này còn hàng không?',
  'How do I reset my password?',
  'What is the delivery time?',
  'I need to update my billing information',
  'Can I get a refund?',
  'Technical support needed',
];

/**
 * Generate HMAC SHA256 signature for Chatwoot webhook
 */
function generateSignature(payload) {
  const hmac = crypto.createHmac('sha256', WEBHOOK_SECRET);
  hmac.update(JSON.stringify(payload));
  return hmac.digest('hex');
}

/**
 * Generate random message payload
 */
function generateMessagePayload() {
  const inboxId = INBOX_IDS[Math.floor(Math.random() * INBOX_IDS.length)];
  const conversationId = Math.floor(Math.random() * 10000);
  const contactId = Math.floor(Math.random() * 1000);

  return {
    id: Math.floor(Math.random() * 1000000),
    content: MESSAGE_TEMPLATES[Math.floor(Math.random() * MESSAGE_TEMPLATES.length)],
    inbox_id: inboxId,
    conversation_id: conversationId,
    message_type: 0, // incoming
    created_at: Date.now(),
    private: false,
    sender: {
      id: contactId,
      name: `Test User ${contactId}`,
      type: 'contact',
    },
    conversation: {
      id: conversationId,
      inbox_id: inboxId,
      status: 'open',
      messages: [],
      meta: {
        sender: {
          id: contactId,
          name: `Test User ${contactId}`,
          email: `user${contactId}@test.com`,
        },
      },
    },
  };
}

/**
 * Generate conversation update payload
 */
function generateConversationPayload() {
  const inboxId = INBOX_IDS[Math.floor(Math.random() * INBOX_IDS.length)];
  const conversationId = Math.floor(Math.random() * 10000);
  const statuses = ['open', 'resolved', 'pending', 'snoozed'];

  return {
    id: conversationId,
    inbox_id: inboxId,
    status: statuses[Math.floor(Math.random() * statuses.length)],
    account_id: 1,
    messages: [],
    meta: {
      sender: {
        id: Math.floor(Math.random() * 1000),
        name: `Test User ${Math.floor(Math.random() * 1000)}`,
      },
    },
  };
}

/**
 * Generate contact update payload
 */
function generateContactPayload() {
  const contactId = Math.floor(Math.random() * 1000);

  return {
    id: contactId,
    name: `Test User ${contactId}`,
    email: `user${contactId}@test.com`,
    phone_number: `+84${Math.floor(Math.random() * 1000000000)}`,
    identifier: `contact-${contactId}`,
    custom_attributes: {
      source: 'load_test',
    },
  };
}

// Artillery processor functions
module.exports = {
  generateSignature,
  generateMessagePayload,
  generateConversationPayload,
  generateContactPayload,

  // Hook for before request
  beforeRequest: (requestParams, context, ee, next) => {
    // Generate complete webhook payload
    const messageData = generateMessagePayload();

    const webhookPayload = {
      event: 'message_created',
      id: messageData.id,
      message_type: messageData.message_type,
      content: messageData.content,
      inbox_id: messageData.inbox_id,
      conversation_id: messageData.conversation_id,
      account_id: 1,
      created_at: messageData.created_at,
      private: messageData.private,
      sender: messageData.sender,
      conversation: messageData.conversation,
    };

    // Generate signature for the complete payload
    const signature = generateSignature(webhookPayload);

    // Set variables for Artillery to use
    context.vars.payload = webhookPayload;
    context.vars.signature = signature;

    return next();
  },
};
