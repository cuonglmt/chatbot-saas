import { TicketConfirmationTimeoutService } from './ticket-confirmation-timeout.service';

function make(env: Record<string, string> = {}) {
  const config = { get: (k: string, d?: any) => env[k] ?? d };
  const prisma = {
    chatwootConversation: {
      findUnique: jest.fn().mockResolvedValue({ chatwootConversationId: '2798' }),
    },
  };
  const confirmations = {
    findRemindCandidates: jest.fn().mockResolvedValue([]),
    findCloseCandidates: jest.fn().mockResolvedValue([]),
    markReminded: jest.fn().mockResolvedValue(undefined),
    resolve: jest.fn().mockResolvedValue(undefined),
  };
  const chatwootApi = { sendMessage: jest.fn().mockResolvedValue({}) };
  const svc = new TicketConfirmationTimeoutService(
    config as any,
    prisma as any,
    confirmations as any,
    chatwootApi as any,
  );
  jest.spyOn((svc as any).logger, 'log').mockImplementation(() => undefined);
  jest.spyOn((svc as any).logger, 'warn').mockImplementation(() => undefined);
  return { svc, prisma, confirmations, chatwootApi };
}

describe('TicketConfirmationTimeoutService', () => {
  it('is a no-op when disabled', async () => {
    const { svc, confirmations } = make({ TICKET_CONFIRM_TIMEOUT_ENABLED: 'false' });
    await svc.run();
    expect(confirmations.findRemindCandidates).not.toHaveBeenCalled();
    expect(confirmations.findCloseCandidates).not.toHaveBeenCalled();
  });

  it('reminds a stale ask once (sends message + stamps remindedAt)', async () => {
    const { svc, confirmations, chatwootApi } = make({ TICKET_CONFIRM_TIMEOUT_ENABLED: 'true' });
    confirmations.findRemindCandidates.mockResolvedValueOnce([
      { id: 'c1', conversationId: 'conv-uuid', organizationId: 'org1' },
    ]);
    await svc.run();
    expect(chatwootApi.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ conversationId: 2798 }),
    );
    expect(confirmations.markReminded).toHaveBeenCalledWith('c1');
  });

  it('closes (expires) an ask that stayed silent after the reminder', async () => {
    const { svc, confirmations, chatwootApi } = make({ TICKET_CONFIRM_TIMEOUT_ENABLED: 'true' });
    confirmations.findCloseCandidates.mockResolvedValueOnce([
      { id: 'c2', conversationId: 'conv-uuid', organizationId: 'org1' },
    ]);
    await svc.run();
    expect(chatwootApi.sendMessage).toHaveBeenCalled();
    expect(confirmations.resolve).toHaveBeenCalledWith('c2', 'expired');
  });

  it('still stamps remindedAt when the conversation cannot be resolved (no infinite retry)', async () => {
    const { svc, prisma, confirmations, chatwootApi } = make({ TICKET_CONFIRM_TIMEOUT_ENABLED: 'true' });
    prisma.chatwootConversation.findUnique.mockResolvedValueOnce(null);
    confirmations.findRemindCandidates.mockResolvedValueOnce([
      { id: 'c3', conversationId: 'missing', organizationId: 'org1' },
    ]);
    await svc.run();
    expect(chatwootApi.sendMessage).not.toHaveBeenCalled();
    expect(confirmations.markReminded).toHaveBeenCalledWith('c3');
  });
});
