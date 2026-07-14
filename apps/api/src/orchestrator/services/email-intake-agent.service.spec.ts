import { EmailIntakeAgentService } from './email-intake-agent.service';
import { IssueData } from '@/ai-engine/conversation-analyzer.service';

const issue = (over: Partial<IssueData> = {}): IssueData => ({
  summary: 'Đơn DO123 không lên hệ thống',
  description: 'Khách báo đơn DO123 chưa đồng bộ.',
  priority: 'medium',
  category: 'bug',
  system: 'default',
  customerIssue: 'sync',
  ...over,
});

const makeConfig = (overrides: Record<string, string> = {}) => ({
  get: (key: string, def?: string) => overrides[key] ?? def ?? '',
});

const makeService = (completeImpl: (p: string) => Promise<string>, cfg = makeConfig()) => {
  const analyzer = { complete: jest.fn(completeImpl) } as any;
  const prisma = {} as any;
  return new EmailIntakeAgentService(cfg as any, prisma, analyzer);
};

describe('EmailIntakeAgentService', () => {
  const history = [{ role: 'user' as const, content: 'Đơn DO123 lỗi' }];

  describe('isEmailInbox', () => {
    it('matches inbox ids from EMAIL_INBOXES CSV', () => {
      const svc = makeService(async () => '{}', makeConfig({ EMAIL_INBOXES: '12, 34 ,56' }));
      expect(svc.isEmailInbox('12')).toBe(true);
      expect(svc.isEmailInbox('34')).toBe(true);
      expect(svc.isEmailInbox('99')).toBe(false);
    });
  });

  describe('check', () => {
    it('is complete when the LLM reports no missing required fields', async () => {
      const svc = makeService(async () => '{"collected":{"orderCode":"DO123"},"missing":[]}');
      const res = await svc.check([issue()], history);
      expect(res.complete).toBe(true);
      expect(res.missing).toEqual([]);
    });

    it('is incomplete and maps missing keys to required fields', async () => {
      const svc = makeService(async () => '{"missing":["orderCode","system"]}');
      const res = await svc.check([issue()], history);
      expect(res.complete).toBe(false);
      expect(res.missing.map((f) => f.key).sort()).toEqual(['orderCode', 'system']);
    });

    it('ignores missing keys that are not REQUIRED fields', async () => {
      // screenshot is in the default spec but not required → must not block ticket creation
      const svc = makeService(async () => '{"missing":["screenshot"]}');
      const res = await svc.check([issue()], history);
      expect(res.complete).toBe(true);
      expect(res.missing).toEqual([]);
    });

    it('fails open (complete) when the LLM throws', async () => {
      const svc = makeService(async () => {
        throw new Error('llm down');
      });
      const res = await svc.check([issue()], history);
      expect(res.complete).toBe(true);
    });

    it('fails open (complete) when the LLM output is unparseable', async () => {
      const svc = makeService(async () => 'totally not json');
      const res = await svc.check([issue()], history);
      expect(res.complete).toBe(true);
    });

    it('short-circuits to complete when no required fields are configured', async () => {
      const svc = makeService(async () => '{"missing":["orderCode"]}', makeConfig({ EMAIL_REQUIRED_FIELDS: '[]' }));
      const res = await svc.check([issue()], history);
      expect(res.complete).toBe(true);
    });
  });

  describe('draftClarification', () => {
    it('greets the customer and lists each missing field label', () => {
      const svc = makeService(async () => '{}');
      const missing = [
        { key: 'orderCode', label: 'Mã đơn', description: 'mã đơn liên quan', required: true },
        { key: 'system', label: 'Hệ thống', description: 'phân hệ gặp lỗi', required: true },
      ];
      const out = svc.draftClarification(missing, 'Anh Tú');
      expect(out).toContain('Anh Tú');
      expect(out).toContain('Mã đơn: mã đơn liên quan');
      expect(out).toContain('Hệ thống: phân hệ gặp lỗi');
    });
  });
});
