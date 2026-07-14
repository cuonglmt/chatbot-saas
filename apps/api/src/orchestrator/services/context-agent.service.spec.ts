import { ContextAgentService } from './context-agent.service';

/** Build a ContextAgentService with mocked deps. */
function make(entries: any[], reporterId: string, opts: { visionEnabled?: boolean } = {}) {
  const config = { get: (k: string, d?: any) => (k === 'APP_URL' ? 'https://app.test' : d) };
  const prisma = { attachment: { create: jest.fn(), update: jest.fn() } };
  const imageAgent = {
    isEnabled: jest.fn().mockReturnValue(opts.visionEnabled ?? false),
    fetchImage: jest.fn(),
    describe: jest.fn(),
  };
  const groupContext = {
    contextForConversation: jest.fn().mockResolvedValue({ entries, reporterId }),
  };
  const svc = new ContextAgentService(
    config as any,
    prisma as any,
    imageAgent as any,
    groupContext as any,
  );
  return { svc, imageAgent, groupContext };
}

const REPORTER = 'reporter-A';
const BATCH = [
  { senderType: 'contact', content: '[@2000189048102850981] lỗi tạo chuyến DI123', attachments: [] },
];

describe('ContextAgentService — group context block', () => {
  it('keeps the reporter own messages + ASM replies, drops other members chatter', async () => {
    const entries = [
      { oa: false, s: REPORTER, name: 'Chị Lan', text: 'kho 070 nhận rồi mà app chưa cập nhật' },
      { oa: false, s: 'other-B', name: 'Khách', text: 'còn 1x40 đóng Hải Phòng ace nào có xe' },
      { oa: false, s: REPORTER, name: 'Chị Lan', text: '[@2000189048102850981] lỗi tạo chuyến DI123' }, // == batch → deduped
      { oa: true, s: 'oa', name: 'ASM/OA', text: 'dạ team đang check nhé' },
    ];
    const { svc } = make(entries, REPORTER);
    const block = await svc.build(BATCH as any, 555);

    expect(block).toContain('--- Bối cảnh nhóm (gần đây) ---');
    expect(block).toContain('kho 070 nhận rồi mà app chưa cập nhật'); // reporter lead-up kept
    expect(block).toContain('[ASM/OA] dạ team đang check nhé'); // ASM kept
    expect(block).not.toContain('Hải Phòng'); // other member chatter dropped
    // the @ line equal to the batch verbatim is deduped out of the group block
    expect((block!.match(/lỗi tạo chuyến DI123/g) || []).length).toBe(1); // only in verbatim section
  });

  it('returns undefined group block when only other members chatter exists', async () => {
    const entries = [
      { oa: false, s: 'other-B', name: 'Khách', text: 'còn xe đóng Hải Phòng' },
      { oa: false, s: 'other-C', name: 'Khách', text: 'cần vỏ 40 trả Hà Nội' },
    ];
    const { svc } = make(entries, REPORTER);
    const block = await svc.build(BATCH as any, 555);
    // verbatim section still present, but NO group block
    expect(block).toContain('Nội dung khách hàng');
    expect(block).not.toContain('Bối cảnh nhóm');
  });

  it('no group context (no conversation id) → only verbatim', async () => {
    const { svc, groupContext } = make([], REPORTER);
    const block = await svc.build(BATCH as any, undefined);
    expect(groupContext.contextForConversation).not.toHaveBeenCalled();
    expect(block).toContain('Nội dung khách hàng');
    expect(block).not.toContain('Bối cảnh nhóm');
  });
});
