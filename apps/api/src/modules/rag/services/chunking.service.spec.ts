import { Test, TestingModule } from '@nestjs/testing';
import { ChunkingService } from './chunking.service';

describe('ChunkingService', () => {
  let service: ChunkingService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [ChunkingService],
    }).compile();

    service = module.get<ChunkingService>(ChunkingService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('chunkContent', () => {
    it('should split content into chunks with overlap', () => {
      // Real-ish prose (an unbroken 1000-char alnum run would be stripped as base64 junk).
      const content = 'quy trình xử lý đơn hàng '.repeat(80);
      const chunks = service.chunkContent(content, {
        chunkSize: 100,
        overlap: 20,
      });

      expect(chunks.length).toBeGreaterThan(1);
      expect(chunks[0].index).toBe(0);
      expect(chunks[0].metadata.tokenCount).toBeLessThanOrEqual(100);
    });

    it('should handle empty content', () => {
      const chunks = service.chunkContent('', {
        chunkSize: 512,
        overlap: 128,
      });

      expect(chunks.length).toBe(0);
    });

    it('should use default chunk size and overlap', () => {
      const content = 'test content';
      const chunks = service.chunkContent(content);

      expect(chunks.length).toBeGreaterThan(0);
      expect(chunks[0].content).toBeTruthy();
    });

    it('should include metadata in chunks', () => {
      const content = 'test content for chunking';
      const chunks = service.chunkContent(content);

      expect(chunks[0].metadata).toBeDefined();
      expect(chunks[0].metadata.tokenCount).toBeGreaterThan(0);
      expect(chunks[0].metadata.startToken).toBeDefined();
      expect(chunks[0].metadata.endToken).toBeDefined();
    });
  });

  describe('clean (base64/image junk stripping)', () => {
    const b64 = 'iVBORw0KGgoAAAANSUhEUgAA' + 'A'.repeat(150) + 'Kk';

    it('removes markdown images with data URIs including the caption husk', () => {
      const content = `# Quy trình nhập\nBước 1: quét mã LPN.\n![Untitled](data:image/png;base64,${b64})\nBước 2: xác nhận.`;
      const chunks = service.chunkContent(content, { docTitle: 'SWM' });
      const joined = chunks.map((c) => c.content).join('\n');
      expect(joined).not.toContain('base64');
      expect(joined).not.toContain('![Untitled]');
      expect(joined).toContain('Bước 1: quét mã LPN.');
      expect(joined).toContain('Bước 2: xác nhận.');
    });

    it('removes bare data:image URIs', () => {
      const content = `Nội dung thật.\ndata:image/jpeg;base64,${b64}\nNội dung tiếp.`;
      const chunks = service.chunkContent(content);
      const joined = chunks.map((c) => c.content).join('\n');
      expect(joined).not.toContain('data:image');
      expect(joined).toContain('Nội dung thật.');
    });

    it('removes bare base64 runs (>=120 chars) like Notion export leftovers', () => {
      const content = `**2.2. Tích hợp tạo lệnh mua hàng (PO_info)**\n${b64}\nGửi request tới endpoint.`;
      const chunks = service.chunkContent(content);
      const joined = chunks.map((c) => c.content).join('\n');
      expect(joined).not.toContain(b64.slice(0, 40));
      expect(joined).toContain('Gửi request tới endpoint.');
    });

    it('preserves legit content: URLs, hex hashes, 100-char tokens, Vietnamese prose', () => {
      const url = 'https://api.example.com/v1/orders?id=abc123&status=confirmed&page=2';
      const hex = 'a'.repeat(64); // sha256-style
      const token100 = 'Ab9'.repeat(33); // 99 chars, below threshold
      const content = `Xem tài liệu tại ${url}\nHash: ${hex}\nToken: ${token100}\nHướng dẫn xử lý đơn hàng xuất kho.`;
      const chunks = service.chunkContent(content);
      const joined = chunks.map((c) => c.content).join('\n');
      expect(joined).toContain(url);
      expect(joined).toContain(hex);
      expect(joined).toContain(token100);
      expect(joined).toContain('Hướng dẫn xử lý đơn hàng xuất kho.');
    });
  });

  describe('countTokens', () => {
    it('should count tokens correctly', () => {
      const text = 'Hello world';
      const count = service.countTokens(text);

      expect(count).toBeGreaterThan(0);
      expect(typeof count).toBe('number');
    });

    it('should return 0 for empty string', () => {
      const count = service.countTokens('');
      expect(count).toBe(0);
    });
  });

  describe('estimateChunkCount', () => {
    it('should estimate chunk count correctly', () => {
      const text = 'a'.repeat(1000);
      const estimate = service.estimateChunkCount(text, 100, 20);

      expect(estimate).toBeGreaterThan(0);
      expect(typeof estimate).toBe('number');
    });

    it('should use default values', () => {
      const text = 'test content';
      const estimate = service.estimateChunkCount(text);

      expect(estimate).toBeGreaterThan(0);
    });
  });
});
