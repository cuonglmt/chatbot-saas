import { cleanEmailBody } from './orchestrator.email';

describe('cleanEmailBody', () => {
  it('returns empty string for null/empty input', () => {
    expect(cleanEmailBody(null)).toBe('');
    expect(cleanEmailBody(undefined)).toBe('');
    expect(cleanEmailBody('')).toBe('');
  });

  it('keeps a plain body unchanged', () => {
    expect(cleanEmailBody('Đơn DO123 bị lỗi đồng bộ.')).toBe('Đơn DO123 bị lỗi đồng bộ.');
  });

  it('drops the English "On ... wrote:" quoted trailer', () => {
    const input = [
      'Em vẫn chưa thấy đơn lên hệ thống.',
      '',
      'On Mon, Jan 1, 2026 at 10:00 AM Support <s@x.com> wrote:',
      '> Anh vui lòng gửi mã đơn.',
      '> Trân trọng.',
    ].join('\n');
    expect(cleanEmailBody(input)).toBe('Em vẫn chưa thấy đơn lên hệ thống.');
  });

  it('drops the Vietnamese "Vào ... đã viết:" quoted trailer', () => {
    const input = 'Mã đơn là DO999.\nVào Th 2, 1 thg 1 2026 lúc 10:00 Support đã viết:\n> nội dung cũ';
    expect(cleanEmailBody(input)).toBe('Mã đơn là DO999.');
  });

  it('drops an Outlook "Original Message" / From: header block', () => {
    const input = [
      'Lỗi vẫn còn ạ.',
      '-----Original Message-----',
      'From: Support',
      'Sent: Monday',
      'To: Customer',
    ].join('\n');
    expect(cleanEmailBody(input)).toBe('Lỗi vẫn còn ạ.');
  });

  it('strips a signature after the -- delimiter', () => {
    const input = 'Cảm ơn anh.\n--\nNguyễn Văn A\nCông ty X';
    expect(cleanEmailBody(input)).toBe('Cảm ơn anh.');
  });

  it('drops standalone quoted lines', () => {
    const input = '> dòng trích dẫn\nNội dung mới của em.';
    expect(cleanEmailBody(input)).toBe('Nội dung mới của em.');
  });

  it('falls back to original text when cleaning empties everything', () => {
    const input = '> toàn bộ là trích dẫn\n> dòng 2';
    expect(cleanEmailBody(input)).toBe('> toàn bộ là trích dẫn\n> dòng 2');
  });
});
