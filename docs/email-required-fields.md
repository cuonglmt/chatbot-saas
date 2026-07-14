# Required-fields spec — luồng tạo ticket từ email khách hàng

> Spec nghiệp vụ cho cổng "đủ/thiếu thông tin" của luồng email → Jira ticket.
> Code đọc spec này tại `apps/api/src/orchestrator/services/email-intake.config.ts`
> (`EMAIL_REQUIRED_FIELDS_DEFAULT`). Có thể override bằng env `EMAIL_REQUIRED_FIELDS` (JSON).

## Mục đích

Khi khách gửi email raise vấn đề, orchestrator kiểm tra email có đủ thông tin **bắt buộc** để
tạo một ticket xử lý được hay không:

- **Đủ** → tạo Jira ticket ngay.
- **Thiếu** → soạn **một** email hỏi khách bổ sung đúng các field còn thiếu (1 lượt, theo
  `EMAIL_INTAKE_MAX_ROUNDS`, mặc định 1). Khách trả lời → kiểm lại; vẫn thiếu → escalate
  `needs-agent` (không tự tạo ticket).

Chỉ field **`required: true`** mới chặn việc tạo ticket. Field tùy chọn không bao giờ làm khách
bị hỏi lại; nếu khách có cung cấp thì vẫn được đưa vào mô tả ticket.

## Bộ field

### Bắt buộc (chặn tạo ticket cho đến khi có đủ)

| key | Nhãn (gửi cho khách) | Mô tả / cần gì |
|---|---|---|
| `orderCode` | Mã đơn / mã tham chiếu | Mã đơn hàng, mã chuyến, DO/DI/ST hoặc số container liên quan đến vấn đề. |
| `system` | Hệ thống / phân hệ | Hệ thống hoặc phân hệ đang gặp vấn đề (ví dụ COS, STM, SWM). |
| `problemDescription` | Mô tả vấn đề | Mô tả cụ thể lỗi/sự cố đang gặp. |

### Tùy chọn (không chặn; đưa vào ticket nếu khách có cung cấp)

| key | Nhãn | Mô tả |
|---|---|---|
| `screen` | Màn hình / chức năng | Màn hình hoặc chức năng nơi phát sinh lỗi. |
| `expectedVsActual` | Kỳ vọng vs thực tế | Kết quả mong muốn so với kết quả thực tế. |
| `occurredAt` | Thời điểm xảy ra | Thời gian phát sinh vấn đề. |
| `account` | Tài khoản gặp lỗi | Tài khoản/username gặp lỗi (nếu liên quan phân quyền/đăng nhập). |
| `screenshot` | Ảnh màn hình | Ảnh chụp màn hình lỗi (nếu có). |

## Cách đánh giá đủ/thiếu

Việc xác định một field "đã được cung cấp rõ ràng" hay chưa do **LLM** thực hiện
(`EmailIntakeAgentService.check`), đọc toàn bộ nội dung email + các issue đã trích xuất, đối
chiếu với bộ field bắt buộc, trả về JSON `{ collected, missing }`. Lý do dùng LLM thay vì parse
cứng: khách diễn đạt tự nhiên ("đơn DO12345 trên COS không lên được màn hình giao hàng") — LLM
nhận ra `orderCode=DO12345`, `system=COS`, có `problemDescription`, nên **không** hỏi lại.

**Fail-open:** nếu LLM lỗi/không parse được → coi như đủ và tạo ticket (thà tạo ticket còn hơn
kẹt khách trong vòng hỏi). Hành vi này có thể đổi trong `check()`.

## Cách chỉnh spec

1. **Đổi nhanh theo môi trường (không build lại):** set env `EMAIL_REQUIRED_FIELDS` = JSON array,
   ví dụ siết thêm `screen` thành bắt buộc:
   ```json
   [
     {"key":"orderCode","label":"Mã đơn / mã tham chiếu","description":"...","required":true},
     {"key":"system","label":"Hệ thống / phân hệ","description":"...","required":true},
     {"key":"problemDescription","label":"Mô tả vấn đề","description":"...","required":true},
     {"key":"screen","label":"Màn hình / chức năng","description":"...","required":true}
   ]
   ```
   Env không hợp lệ → tự fallback về spec mặc định (an toàn).
2. **Đổi mặc định (có build):** sửa `EMAIL_REQUIRED_FIELDS_DEFAULT` trong
   `apps/api/src/orchestrator/services/email-intake.config.ts` và cập nhật doc này cho khớp.

## Liên quan

- Cờ vận hành: `EMAIL_INBOXES`, `EMAIL_INTAKE_MAX_ROUNDS`, `EMAIL_REQUIRED_FIELDS` (xem `CLAUDE.md`).
- Luồng tổng thể + RESUME/escalate: `apps/api/src/orchestrator/services/orchestrator.service.ts`.
