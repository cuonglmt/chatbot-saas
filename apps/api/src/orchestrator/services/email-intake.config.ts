/**
 * Required-fields spec for the email "raise an issue" intake.
 *
 * The orchestrator's EmailIntakeAgentService checks each customer email against this spec; if a
 * `required` field is missing it asks the customer (once) to supply it before creating a ticket.
 *
 * Source of truth for the spec: docs/email-required-fields.md. The list below mirrors that doc
 * (3 required + 5 optional). It is overridable WITHOUT a code change by setting env
 * `EMAIL_REQUIRED_FIELDS` to a JSON array of RequiredField (e.g. to tighten/relax per environment).
 */

export interface RequiredField {
  /** Stable machine key (also used in the LLM JSON contract). */
  key: string;
  /** Human label shown to the customer in the clarification email. */
  label: string;
  /** Short hint describing what we need, shown to both the LLM and the customer. */
  description: string;
  /** Whether a ticket may NOT be created until this field is present. */
  required: boolean;
}

// Mirrors docs/email-required-fields.md. Required = blocks ticket creation until provided.
export const EMAIL_REQUIRED_FIELDS_DEFAULT: RequiredField[] = [
  // --- Bắt buộc (chặn tạo ticket) ---
  {
    key: 'orderCode',
    label: 'Mã đơn / mã tham chiếu',
    description: 'Mã đơn hàng, mã chuyến, DO/DI/ST hoặc số container liên quan đến vấn đề.',
    required: true,
  },
  {
    key: 'system',
    label: 'Hệ thống / phân hệ',
    description: 'Hệ thống hoặc phân hệ đang gặp vấn đề (ví dụ COS, STM, SWM).',
    required: true,
  },
  {
    key: 'problemDescription',
    label: 'Mô tả vấn đề',
    description: 'Mô tả cụ thể lỗi/sự cố đang gặp.',
    required: true,
  },
  // --- Tùy chọn (không chặn; vẫn đưa vào ticket nếu khách cung cấp) ---
  {
    key: 'screen',
    label: 'Màn hình / chức năng',
    description: 'Màn hình hoặc chức năng nơi phát sinh lỗi.',
    required: false,
  },
  {
    key: 'expectedVsActual',
    label: 'Kỳ vọng vs thực tế',
    description: 'Kết quả mong muốn so với kết quả thực tế đang xảy ra.',
    required: false,
  },
  {
    key: 'occurredAt',
    label: 'Thời điểm xảy ra',
    description: 'Thời gian phát sinh vấn đề.',
    required: false,
  },
  {
    key: 'account',
    label: 'Tài khoản gặp lỗi',
    description: 'Tài khoản/username đang gặp lỗi (nếu liên quan đến phân quyền/đăng nhập).',
    required: false,
  },
  {
    key: 'screenshot',
    label: 'Ảnh màn hình',
    description: 'Ảnh chụp màn hình lỗi (nếu có).',
    required: false,
  },
];

/**
 * Resolve the active spec: env override (JSON) if valid, else the placeholder default.
 * Mirrors the safeJson pattern in ticket-agent.service.ts.
 */
export function resolveRequiredFields(rawEnv: string | undefined): RequiredField[] {
  if (!rawEnv) return EMAIL_REQUIRED_FIELDS_DEFAULT;
  try {
    const parsed = JSON.parse(rawEnv);
    if (Array.isArray(parsed) && parsed.every((f) => f && typeof f.key === 'string')) {
      return parsed as RequiredField[];
    }
  } catch {
    /* fall through to default */
  }
  return EMAIL_REQUIRED_FIELDS_DEFAULT;
}
