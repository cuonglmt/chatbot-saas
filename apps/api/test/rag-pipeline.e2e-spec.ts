import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';

/**
 * RAG Pipeline E2E Tests
 *
 * Tests the full RAG pipeline against the REAL database:
 * - Embedding generation (Ollama / Gemini)
 * - Vector search (pgvector cosine similarity)
 * - System filtering (COS, STM, SWM)
 * - Result enrichment (KB title, confidence)
 * - Stats endpoint
 *
 * Prerequisites:
 * - PostgreSQL with pgvector running
 * - KB data indexed (101 docs, 1768 chunks with embeddings)
 * - Ollama running on localhost:11435 with nomic-embed-text
 */
describe('RAG Pipeline (e2e)', () => {
  let app: INestApplication;
  let accessToken: string;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();

    // Login to get token
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'admin@slg.io', password: 'Admin123!' })
      .expect(200);

    accessToken = loginRes.body.accessToken;
    expect(accessToken).toBeDefined();
  }, 30000);

  afterAll(async () => {
    await app.close();
  });

  describe('POST /api/v1/rag/search', () => {
    it('should return search results for Vietnamese query', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/rag/search')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ query: 'quy trình triển khai dự án', topK: 5 })
        .expect(201);

      expect(res.body).toHaveProperty('query', 'quy trình triển khai dự án');
      expect(res.body).toHaveProperty('results');
      expect(res.body).toHaveProperty('total');
      expect(res.body).toHaveProperty('performanceMs');
      expect(Array.isArray(res.body.results)).toBe(true);
      expect(res.body.results.length).toBeGreaterThan(0);
      expect(res.body.results.length).toBeLessThanOrEqual(5);

      // Verify result structure
      const first = res.body.results[0];
      expect(first).toHaveProperty('content');
      expect(first).toHaveProperty('similarity');
      expect(first).toHaveProperty('chunkIndex');
      expect(first).toHaveProperty('source');
      expect(first).toHaveProperty('confidence');
      expect(first.source).toHaveProperty('id');
      expect(first.source).toHaveProperty('title');

      // Similarity should be between 0 and 1
      expect(first.similarity).toBeGreaterThan(0);
      expect(first.similarity).toBeLessThanOrEqual(1);

      // Confidence should be valid
      expect(['high', 'medium', 'low']).toContain(first.confidence);
    }, 15000);

    it('should respect topK limit', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/rag/search')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ query: 'hỗ trợ khách hàng', topK: 2 })
        .expect(201);

      expect(res.body.results.length).toBeLessThanOrEqual(2);
      expect(res.body.total).toBeLessThanOrEqual(2);
    }, 15000);

    it('should filter by system tag (STM)', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/rag/search')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ query: 'vận chuyển hàng hóa', topK: 5, system: 'STM' })
        .expect(201);

      expect(res.body.system).toBe('STM');
      // All results should be from STM system
      for (const result of res.body.results) {
        expect(result.source.system).toBe('STM');
      }
    }, 15000);

    it('should filter by system tag (SWM)', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/rag/search')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ query: 'quản lý kho bãi', topK: 5, system: 'SWM' })
        .expect(201);

      expect(res.body.system).toBe('SWM');
      for (const result of res.body.results) {
        expect(result.source.system).toBe('SWM');
      }
    }, 15000);

    it('should return results sorted by similarity (descending)', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/rag/search')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ query: 'đào tạo nhân viên mới', topK: 5 })
        .expect(201);

      const similarities = res.body.results.map((r: any) => r.similarity);
      for (let i = 1; i < similarities.length; i++) {
        expect(similarities[i - 1]).toBeGreaterThanOrEqual(similarities[i]);
      }
    }, 15000);

    it('should respect minSimilarity threshold', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/rag/search')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ query: 'hướng dẫn sử dụng', topK: 10, minSimilarity: 0.5 })
        .expect(201);

      for (const result of res.body.results) {
        expect(result.similarity).toBeGreaterThanOrEqual(0.5);
      }
    }, 15000);

    it('should complete search within 2 seconds', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/rag/search')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ query: 'báo cáo tình trạng hệ thống', topK: 5 })
        .expect(201);

      expect(res.body.performanceMs).toBeLessThan(2000);
    }, 15000);

    it('should return 401 without auth token', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/rag/search')
        .send({ query: 'test' })
        .expect(401);
    });

    it('should handle empty query gracefully', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/rag/search')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ query: '', topK: 5 });

      // Should return 400 or empty results
      expect([200, 400]).toContain(res.status);
    }, 15000);
  });

  describe('GET /api/v1/rag/stats', () => {
    it('should return KB statistics', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/rag/stats')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      expect(res.body).toHaveProperty('docs');
      expect(res.body).toHaveProperty('chunks');
      expect(res.body).toHaveProperty('embedded');
      expect(res.body).toHaveProperty('systems');

      // Should have real data
      expect(res.body.docs).toBeGreaterThan(0);
      expect(res.body.chunks).toBeGreaterThan(0);
      expect(res.body.embedded).toBeGreaterThan(0);

      // All chunks should be embedded
      expect(res.body.embedded).toBe(res.body.chunks);

      // Systems should include known systems
      const systemNames = res.body.systems.map((s: any) => s.system);
      expect(systemNames).toContain('STM');
      expect(systemNames).toContain('SWM');
    });

    it('should return 401 without auth', async () => {
      await request(app.getHttpServer()).get('/api/v1/rag/stats').expect(401);
    });
  });

  describe('Search quality', () => {
    it('should return relevant results for domain-specific queries', async () => {
      const queries = [
        { query: 'quy trình triển khai', expectedSystem: 'Training' },
        { query: 'hệ thống vận tải', expectedSystem: 'STM' },
        { query: 'quản lý kho', expectedSystem: 'SWM' },
      ];

      for (const { query, expectedSystem } of queries) {
        const res = await request(app.getHttpServer())
          .post('/api/v1/rag/search')
          .set('Authorization', `Bearer ${accessToken}`)
          .send({ query, topK: 3, minSimilarity: 0.3 })
          .expect(201);

        expect(res.body.results.length).toBeGreaterThan(0);

        // Top result should have reasonable similarity
        expect(res.body.results[0].similarity).toBeGreaterThan(0.4);

        // Content should not be empty
        expect(res.body.results[0].content.length).toBeGreaterThan(10);
      }
    }, 30000);

    it('should return different results for different queries', async () => {
      const [res1, res2] = await Promise.all([
        request(app.getHttpServer())
          .post('/api/v1/rag/search')
          .set('Authorization', `Bearer ${accessToken}`)
          .send({ query: 'đào tạo nhân viên', topK: 3 }),
        request(app.getHttpServer())
          .post('/api/v1/rag/search')
          .set('Authorization', `Bearer ${accessToken}`)
          .send({ query: 'xử lý lỗi hệ thống', topK: 3 }),
      ]);

      const ids1 = res1.body.results.map((r: any) => r.source.id);
      const ids2 = res2.body.results.map((r: any) => r.source.id);

      // Results should not be identical
      const overlap = ids1.filter((id: string) => ids2.includes(id));
      expect(overlap.length).toBeLessThan(ids1.length);
    }, 15000);
  });
});
