/**
 * Setup test environment variables
 * This file is loaded before all E2E tests
 */

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.DATABASE_URL ||
  'postgresql://postgres:postgres@localhost:5432/chatbot_dev?schema=public';
process.env.JWT_SECRET = 'test-secret-key-for-testing-minimum-32-characters-long';
process.env.JWT_EXPIRES_IN = '1h';
process.env.GEMINI_API_KEY = process.env.GEMINI_API_KEY || 'test-gemini-api-key-for-testing';
process.env.GEMINI_MODEL = 'gemini-1.5-flash';
process.env.GEMINI_EMBEDDING_MODEL = 'text-embedding-004';
process.env.GEMINI_OUTPUT_DIMENSIONALITY = '768';
process.env.REDIS_HOST = 'localhost';
process.env.REDIS_PORT = '6379';
process.env.CORS_ORIGIN = 'http://localhost:3001';
process.env.METRICS_API_KEY = 'test-metrics-key';

// Disable metrics collection in tests to avoid Redis connection requirements
process.env.METRICS_ENABLED = 'false';
