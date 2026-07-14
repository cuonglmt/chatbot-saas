# Agent Orchestrator & Problem-Detection Design

**Project:** Multi-Tenant AI Chatbot SaaS
**Version:** 1.0
**Last Updated:** 2026-06-14
**Status:** ✅ ĐÃ HOÀN THÀNH — cả 4 phase đã triển khai, test, merge vào `master` & push origin (HEAD `5bef9eb`). Còn lại là cấu hình vận hành (LLM/embedding keys, allowlist, Jira workflow) khi lên production.
**Author:** Lê Thức + Claude

---

## Table of Contents

1. [Bối cảnh & Vấn đề](#1-bối-cảnh--vấn-đề)
2. [Mục tiêu & Phạm vi](#2-mục-tiêu--phạm-vi)
3. [Hiện trạng code](#3-hiện-trạng-code)
4. [Các quyết định kiến trúc](#4-các-quyết-định-kiến-trúc)
5. [Luồng tổng thể (mới)](#5-luồng-tổng-thể-mới)
6. [Thành phần 1 — Message Buffer (debounce)](#6-thành-phần-1--message-buffer-debounce)
7. [Thành phần 2 — Lưu attachment thật](#7-thành-phần-2--lưu-attachment-thật)
8. [Thành phần 3 — Problem Store](#8-thành-phần-3--problem-store)
9. [Thành phần 4 — Các Agent](#9-thành-phần-4--các-agent)
10. [Thành phần 5 — Hybrid Orchestrator](#10-thành-phần-5--hybrid-orchestrator)
11. [Thành phần 6 — Phản hồi gộp](#11-thành-phần-6--phản-hồi-gộp)
12. [Thay đổi data model (Prisma)](#12-thay-đổi-data-model-prisma)
13. [Cấu hình / Env](#13-cấu-hình--env)
14. [Lộ trình triển khai theo Phase](#14-lộ-trình-triển-khai-theo-phase)
15. [Rủi ro & Câu hỏi mở](#15-rủi-ro--câu-hỏi-mở)

---

## 1. Bối cảnh & Vấn đề

Phần lớn tin nhắn đến từ **Zalo** (qua Chatwoot). Đặc thù của hội thoại Zalo:

- Một tin nhắn gồm **cả ảnh và text** (ảnh thường là screenshot lỗi — rất quan trọng).
- Người dùng **tách 1 vấn đề thành nhiều tin nhắn** rời rạc.

Bài toán nghiệp vụ: từ chuỗi tin rời rạc đó phải đi qua chuỗi
**nhận diện vấn đề → phân loại → chọn agent → phản hồi**.
Khâu khó nhất là **nhận diện đâu là một "vấn đề"**.

> **Insight then chốt:** hành vi "tách 1 ý thành nhiều tin" là **phổ quát** cho mọi
> kênh chat (web widget, Facebook...), không riêng Zalo. Vì mọi kênh đều hội tụ về
> Chatwoot, ta giải quyết một lần ở tầng Chatwoot-webhook thay vì riêng cho Zalo.

"Nhận diện khoảng tin nhắn" thực ra là **hai bài toán tách biệt**:

| | Bài toán | Cách giải |
|---|---|---|
| **A. Gom theo thời gian** (debounce) | Khi nào user "gõ xong"? | Kỹ thuật thuần — cửa sổ debounce có timer, **không cần AI** |
| **B. Tách ngữ nghĩa** (segmentation) | Trong batch có mấy vấn đề riêng? | AI/LLM — `SegmentationAgent` |

Nếu chỉ làm B mà bỏ A, LLM luôn nhận từng mảnh rời và không đủ ngữ cảnh.

---

## 2. Mục tiêu & Phạm vi

**Mục tiêu**

1. Gom các tin nhắn rời rạc của một hội thoại thành **một batch** trước khi xử lý AI.
2. Giữ lại **ảnh/attachment thật** từ Zalo (thay vì placeholder text).
3. Tách batch thành **các vấn đề riêng biệt** (multi-issue, real-time).
4. Có **kho vấn đề (Problem Store)** persistent, dedup/reopen bằng vector similarity.
5. **Orchestrator hybrid** điều phối các agent: pipeline xác định cho happy-path,
   LLM-router cho ca lạ.
6. Trả về user **một phản hồi gộp** cho nhiều vấn đề (không spam nhiều tin).

**Ngoài phạm vi (lần này)**

- OCR / vision phân tích nội dung ảnh (chỉ **lưu** attachment, phân tích để sau).
- Thay thế toàn bộ scheduler tạo ticket batch 5 phút hiện có (sẽ song song / migrate dần).

---

## 3. Hiện trạng code

| Khía cạnh | Hiện trạng |
|---|---|
| Ảnh Zalo | Bị chuyển thành placeholder `[Hinh anh] <url>` tại `zalo-webhook.controller.ts` (~dòng 94). **Mất dữ liệu ảnh.** Model `Attachment` đã tồn tại nhưng **không được dùng** cho Zalo. |
| Gom tin | **Không có debounce/aggregation.** Mỗi tin = 1 webhook → 1 message → 1 job AI (`chatwoot-webhook.service.ts` ~dòng 142). |
| Điểm hội tụ | **Mọi kênh** đều qua `chatwoot-webhook.service.ts` → đây là cổ chai chung để đặt debounce. |
| Tách vấn đề | `ConversationAnalyzerService` đã tách multi-issue (`IssueData[]`), nhưng chạy **batch theo lịch mỗi 5 phút** trên cả conversation, không real-time. |
| Kho vấn đề | **Không tồn tại.** `IssueData` chỉ là object tạm trong RAM. |
| Dedup ticket | Có (anchor-word + reference code) nhưng **chỉ trong `TicketSchedulerService`**; ticket `done/closed` **không** được dedup → luôn tạo mới. **Không có reopen.** |
| Ràng buộc | `JiraTicket` có `@@unique([organizationId, conversationId])` → 1 ticket / conversation. |
| Agent/orchestrator | **Chưa có** — không tool-calling, không routing, pipeline tuyến tính. |
| LLM | OpenAI-compatible SDK (Groq/Kimi/Zai...) + Gemini fallback. **Chưa dùng structured output / function-calling.** |
| Embedding | pgvector 768d, `VectorSearchService` + `SystemDetectionService` (COS/STM/SWM/Training). |

---

## 4. Các quyết định kiến trúc

| # | Quyết định | Lý do |
|---|---|---|
| D1 | **Orchestrator = Hybrid 2 tầng.** Tầng 1 pipeline xác định (happy-path); Tầng 2 LLM-router (function-calling) khi Tầng 1 mơ hồ / ra 0 vấn đề. | Luồng support phần lớn xác định → rẻ, dễ test, ít trễ; LLM chỉ dùng đúng chỗ cần. |
| D2 | **Debounce ở tầng Chatwoot-webhook**, key = `conversationId`, window ~20s (chat) / ~0s (email), cap ~60s hoặc ~15 tin. | Cổ chai chung mọi kênh → một implementation phủ tất cả; Zalo vẫn đẩy từng tin vào Chatwoot nên agent thấy đủ chi tiết. |
| D3 | **Ảnh: chỉ lưu attachment thật** (populate model `Attachment`), **chưa** OCR/vision. | Giữ dữ liệu ảnh cho tương lai mà không tăng độ phức tạp ngay. |
| D4 | **Problem Store = entity `Problem` mới có `embedding(768)`.** Dedup/reopen bằng cosine similarity + customer + recency + ref-code. | Tận dụng pgvector sẵn có — tốt hơn anchor-word matching. |
| D5 | Chỉ inbox **bật AI (allowlist)** mới kích hoạt orchestrator. | Tránh inbox nội bộ/test bị xử lý. |

> **Ghi chú thay đổi:** D2 đã được **sửa** so với bản nháp đầu (ban đầu định debounce ở
> tầng Zalo trước khi đẩy vào Chatwoot). Khi nhận ra bài toán phổ quát cho mọi kênh,
> dời xuống tầng Chatwoot-webhook gọn hơn và giữ được granularity trong Chatwoot.

---

## 5. Luồng tổng thể (mới)

```
Zalo webhook ─┐
Web widget   ─┤→ Chatwoot → chatwoot-webhook.service.ts
Facebook     ─┤      (lưu TỪNG tin → agent người thấy đủ chi tiết)
Email        ─┘              │
                             ▼
              ┌──────────────────────────────────────┐
              │ ① MESSAGE BUFFER (debounce)            │
              │   key = conversationId                 │
              │   - window ~20s (chat), ~0s (email)    │
              │   - cap ~60s / ~15 tin                 │
              │   - chỉ inbox bật AI (allowlist)       │
              └───────────────┬────────────────────────┘
                 flush → 1 batch (text + ref attachments)
                              ▼
              ┌──────────────────────────────────────┐
              │ ② ORCHESTRATOR — Hybrid                 │
              │   Tầng 1: pipeline xác định             │
              │   Tầng 2: LLM-router (khi lạ / mơ hồ)   │
              └───────────────┬────────────────────────┘
   Tầng 1:
   ├─ [SegmentationAgent] batch → Problem[]
   ├─ với mỗi Problem:
   │    ├─ [ProblemMatchAgent] vector sim + customer + recency + refcode
   │    │     ├ trùng & ticket mở   → append + comment ticket (không tạo mới)
   │    │     ├ trùng & ticket đóng → REOPEN ticket
   │    │     └ không trùng         → tạo Problem + ticket mới
   │    ├─ [RetrievalAgent]  (RAG hiện có)
   │    └─ [ResponseAgent]   (ChatService hiện có)
   └─ nếu Segmentation = 0 vấn đề / confidence thấp
        → CHUYỂN sang Tầng 2 (LLM-router với tool-calling)
                              ▼
              ③ Gộp phản hồi N vấn đề → 1 tin → gửi về đúng kênh
                 (Chatwoot API → Zalo hook / kênh tương ứng)
```

---

## 6. Thành phần 1 — Message Buffer (debounce)

**Vị trí:** chèn vào `chatwoot-webhook.service.ts`, thay cho việc enqueue job AI ngay
cho từng tin. Mỗi tin inbound → ghi buffer + (re)schedule flush, **chưa** xử lý AI.

**Cơ chế (Redis + Bull delayed job):**

- `RPUSH buf:conv:{conversationId}` với `{messageId, content, senderType, ts, attachmentRefs}`.
- Set `buf:conv:{conversationId}:lastMsgAt = now`, và `:firstMsgAt` nếu chưa có.
- Lên lịch một **Bull delayed job** `flush-conversation` sau `window` giây.
- Khi job nổ:
  1. Nếu `now - lastMsgAt < window` (có tin mới hơn) **và** `now - firstMsgAt < maxWait`
     **và** số tin `< maxMsgs` → **reschedule**, return.
  2. Ngược lại → **flush**: gom toàn bộ tin trong buffer thành 1 batch, xóa buffer keys,
     gọi Orchestrator.
- **Trần an toàn:** chạm `maxWait` (~60s) hoặc `maxMsgs` (~15 tin) → flush ngay dù user
  còn gõ. Tránh user gõ liên tục khiến không bao giờ xử lý.

**Window theo loại kênh:** chat (Zalo/web/FB) = `BUFFER_WINDOW_CHAT_MS`;
email = `BUFFER_WINDOW_EMAIL_MS` (ngắn hoặc 0, vì 1 email = 1 ý trọn vẹn).

**Chỉ tin của khách (`senderType = contact`)** mới reset timer; tin agent/bot không gom.

**Idempotency:** dựa trên `messageId` đã có; tin trùng không RPUSH lần hai.

---

## 7. Thành phần 2 — Lưu attachment thật

Sửa `zalo-webhook.controller.ts`:

- Với event `user_send_image` / `user_send_file`: trích URL thật từ
  `message.attachments[].payload.url` (hoặc `message.url`), kèm `type/mimeType/name`.
- Khi tạo message trong Chatwoot, lưu kèm thông tin attachment; khi Chatwoot webhook
  quay lại, populate model **`Attachment`** (đã có sẵn, đang trống) liên kết với
  `ChatwootMessage`.
- Buffer (Thành phần 1) chỉ giữ **reference** tới attachment, không giữ bytes.
- **Chưa** OCR/vision; chỉ đảm bảo dữ liệu ảnh không bị mất để giai đoạn sau dùng.

> Lưu ý: phần text gộp cho LLM vẫn chèn marker `[Hình ảnh #n]` đúng vị trí để giữ thứ tự
> ngữ cảnh, nhưng nội dung ảnh chưa được "đọc".

---

## 8. Thành phần 3 — Problem Store

Entity **`Problem`** persistent, mỗi vấn đề một bản ghi, có embedding để dedup.

**Logic `ProblemMatchAgent`** (chủ yếu xác định; LLM chỉ làm trọng tài vùng xám):

1. Tính embedding cho vấn đề mới (từ `title + description`).
2. Vector search `Problem` trong cùng `customerId`, `lastSeenAt` trong cửa sổ
   (`PROBLEM_DEDUP_DAYS`, vd 14–30 ngày), `organizationId` khớp.
3. Xác định trùng:
   - **Ref-code trùng** (DO/DI/ST/PO...) → chắc chắn trùng.
   - **Cosine ≥ ngưỡng cao** (`PROBLEM_SIM_HIGH`, vd 0.85) → trùng.
   - **Vùng xám** (`PROBLEM_SIM_LOW`..`HIGH`, vd 0.70–0.85) → hỏi LLM "cùng 1 vấn đề?".
   - Dưới `PROBLEM_SIM_LOW` → không trùng.
4. Hành động:

| Trạng thái match | Hành động |
|---|---|
| Trùng & `status ∈ {open, reopened}` | `lastSeenAt=now`, `occurrenceCount++`, comment thêm ngữ cảnh vào ticket. **Không** tạo ticket mới. |
| Trùng & `status ∈ {resolved, closed}` | **REOPEN**: `status=reopened`, `reopenCount++`, transition Jira ticket về open, comment lý do reopen. |
| Không trùng | Tạo `Problem` mới + ticket mới (qua `TicketAgent`). |

---

## 9. Thành phần 4 — Các Agent

Mỗi "agent" là một **service có interface rõ ràng**, tái dùng tối đa code hiện có.

| Agent | Input → Output | Tận dụng | Việc mới |
|---|---|---|---|
| `SegmentationAgent` | batch (text + ref ảnh + lịch sử) → `Problem[]` | mở rộng `ConversationAnalyzerService` (đã multi-issue) | chạy real-time trên batch thay vì batch 5 phút |
| `ProblemMatchAgent` | `Problem` → `{action: new\|append\|reopen, existing?}` | `VectorSearchService` (pgvector) | logic dedup/reopen ở §8 |
| `RetrievalAgent` | query → KB chunks | `VectorSearchService` + `SystemDetectionService` | — |
| `ResponseAgent` | problem + KB context → reply text | `ChatService` | — |
| `TicketAgent` | action + problem → ticket | `JiraTicketService` | thêm **reopen** + **comment** |

---

## 10. Thành phần 5 — Hybrid Orchestrator

**Tầng 1 — Pipeline xác định (happy-path):**

```
batch
  → SegmentationAgent → Problem[]
  → for each Problem:
        ProblemMatchAgent → action
        RetrievalAgent + ResponseAgent → reply fragment
        TicketAgent → tạo/append/reopen
  → collect reply fragments
```

**Điều kiện chuyển sang Tầng 2 — LLM-router (function-calling):**

- `SegmentationAgent` ra **0 vấn đề** nhưng batch rõ ràng cần xử lý
  (chào hỏi, cảm ơn, hỏi trạng thái đơn, phàn nàn dịch vụ, câu ngoài kịch bản).
- Confidence của bước phân loại/RAG **thấp** hoặc mâu thuẫn.

**Tool của LLM-router (tối thiểu):**

| Tool | Việc |
|---|---|
| `answerFromKB(query)` | trả lời từ KB (gọi RAG + ResponseAgent) |
| `queryTicketStatus(ref)` | tra cứu trạng thái ticket/đơn |
| `escalateToHuman(reason)` | gắn nhãn `needs-agent`, dừng auto-reply |
| `smalltalkReply()` | trả lời xã giao ngắn |

LLM-router nhận: batch + lịch sử + danh sách tool (kèm mô tả). Trả về **một** lời gọi
tool hoặc câu trả lời trực tiếp. Giới hạn số vòng (vd 2–3) để tránh loop.

---

## 11. Thành phần 6 — Phản hồi gộp

Một batch có thể ra N vấn đề. **Không** gửi N tin (spam). Orchestrator gộp thành **một**
tin có cấu trúc, ví dụ:

```
Mình ghi nhận 2 vấn đề:
1. Đơn DO12345 lỗi sync — đã tạo ticket COS-789, bộ phận sẽ xử lý.
2. Hỏi cách tạo booking — hướng dẫn: ...
```

- Gửi qua đường hiện có: `ChatwootApiService.sendMessage` → Chatwoot →
  `chatwoot-hook` (Zalo) hoặc kênh tương ứng.
- Nếu có vấn đề bị `escalateToHuman` → ghi rõ "đã chuyển bộ phận hỗ trợ".

---

## 12. Thay đổi data model (Prisma)

```prisma
model Problem {
  id              String   @id @default(dbgenerated("uuid_generate_v4()")) @db.Uuid
  organizationId  String   @map("organization_id") @db.Uuid
  customerId      String?  @map("customer_id") @db.Uuid
  conversationId  String?  @map("conversation_id") @db.Uuid

  title           String
  description     String   @db.Text
  system          String                       // COS | STM | SWM | default
  category        String                       // bug | support | feature_request | configuration
  subCategory     String?  @map("sub_category") // Logic | Sync | Data | Permission | Upload | API
  priority        String                       // high | medium
  referenceCodes  String[] @map("reference_codes")

  embedding       Unsupported("vector(768)")?  // dedup bằng similarity

  status          String   @default("open")    // open | resolved | closed | reopened
  ticketId        String?  @map("ticket_id") @db.Uuid

  firstSeenAt     DateTime @map("first_seen_at") @db.Timestamptz
  lastSeenAt      DateTime @map("last_seen_at") @db.Timestamptz
  occurrenceCount Int      @default(1) @map("occurrence_count")
  reopenCount     Int      @default(0) @map("reopen_count")

  metadata        Json     @default("{}")
  createdAt       DateTime @default(now()) @map("created_at") @db.Timestamptz
  updatedAt       DateTime @updatedAt @map("updated_at") @db.Timestamptz

  organization    Organization @relation(fields: [organizationId], references: [id])
  customer        Customer?    @relation(fields: [customerId], references: [id])
  ticket          JiraTicket?  @relation(fields: [ticketId], references: [id])

  @@index([organizationId])
  @@index([customerId])
  @@index([status])
  @@index([lastSeenAt])
  // HNSW index cho embedding tạo bằng migration SQL thủ công (giống KnowledgeChunk)
  @@map("problems")
}
```

- Cần thêm relation ngược ở `Organization`, `Customer`, `JiraTicket`.
- `Attachment` model đã đủ field — chỉ cần **populate** từ luồng Zalo (Thành phần 2).
- HNSW vector index tạo bằng raw SQL trong migration (theo mẫu `KnowledgeChunk`).

---

## 13. Cấu hình / Env

_Tên biến thực tế đã triển khai (khác bản nháp ban đầu):_

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `MESSAGE_BUFFER_ENABLED` | `true` | Bật/tắt debounce buffer (kill-switch) |
| `MESSAGE_BUFFER_DEBOUNCE_MS` | `20000` | Cửa sổ im lặng trước khi flush |
| `MESSAGE_BUFFER_MAX_WAIT_MS` | `60000` | Trần thời gian chờ tối đa |
| `MESSAGE_BUFFER_MAX_MSGS` | `15` | Trần số tin trước khi flush |
| `MESSAGE_BUFFER_TTL_SECONDS` | `300` | TTL backstop cho key Redis |
| `AI_ENABLED_INBOXES` | (rỗng) | Allowlist inbox bật orchestrator (fail-closed); scheduler bỏ qua các inbox này |
| `ZALO_ATTACHMENT_MAX_BYTES` | `10485760` | Trần kích thước file Zalo tải về |
| `ZALO_ATTACHMENT_TIMEOUT_MS` | `15000` | Timeout tải/upload attachment |
| `PROBLEM_DEDUP_DAYS` | `21` | Cửa sổ recency khi dedup |
| `PROBLEM_SIM_HIGH` | `0.85` | Ngưỡng cosine "chắc chắn trùng" |
| `PROBLEM_SIM_LOW` | `0.70` | Ngưỡng dưới của vùng xám |
| `PROBLEM_MATCH_TOPK` | `5` | Số ứng viên lấy mỗi lần match |
| `ORCH_CONTEXT_MESSAGES` | `15` | Số tin gần nhất nạp cho segmentation + history |
| `ORCHESTRATOR_MAX_ROUNDS` | `3` | Giới hạn vòng LLM-router |
| `LLM_ROUTER_TIMEOUT_MS` | `60000` | Timeout mỗi lần gọi LLM router |
| `LLM_PRIMARY` / `LLM_FALLBACK` (+ `LLM_<P>_API_KEY/_BASE_URL/_MODEL`) | (rỗng) | Provider LLM cho segmentation + router (router cần model hỗ trợ tool-calling) |

---

## 14. Lộ trình triển khai theo Phase — ✅ HOÀN THÀNH

| Phase | Nội dung | Trạng thái | Commit |
|---|---|---|---|
| **1** | Message Buffer (Chatwoot-webhook) + lưu attachment thật (Zalo) | ✅ Done | `2d34d8c`, `ab561ed` |
| **2** | Entity `Problem` + `ProblemMatchService` (dedup/reopen bằng vector) | ✅ Done | `dcccdad` |
| **3** | Orchestrator Tầng 1 (Segmentation → Match → RAG/Response → Ticket) + phản hồi gộp | ✅ Done | `c581f6b` |
| **4** | LLM-router Tầng 2 (function-calling) cho ca lạ | ✅ Done | `c634b0d` |
| _phụ_ | Handoff scheduler + reopen log + E2E harness | ✅ Done | `4795f18`, `5bef9eb` |

Kèm migration đồng bộ schema (`9cdfd64`). Tất cả đã merge `master` + push origin, build sạch,
35+ unit test xanh, E2E in được output từng agent (`orchestrator.e2e.spec.ts`, guard `ORCH_E2E`).

**Khác biệt so với nháp:** debounce đặt ở tầng Chatwoot-webhook (phủ mọi kênh) thay vì tầng
Zalo; vùng xám similarity coi là "không trùng" (chưa dùng LLM tiebreaker — để mở rộng sau);
attachment chỉ lưu, chưa OCR/vision.

---

## 15. Rủi ro & Câu hỏi mở

1. **Trễ phản hồi:** debounce thêm ~20s độ trễ. Chấp nhận được với support, nhưng cần
   theo dõi; cân nhắc gửi "đang xem giúp bạn..." tức thì nếu cần.
2. **Chất lượng segmentation:** LLM tách sai số vấn đề → tạo thừa/thiếu ticket. Cần
   ngưỡng confidence + cho phép gộp/tách thủ công.
3. **Ngưỡng similarity dedup:** cần tinh chỉnh bằng dữ liệu thật; vùng xám gọi LLM tốn
   thêm chi phí.
4. **Trùng lặp với scheduler 5 phút:** ✅ ĐÃ XỬ LÝ — `TicketSchedulerService` bỏ qua các
   conversation thuộc inbox trong `AI_ENABLED_INBOXES` (orchestrator lo, scheduler lo phần còn lại).
5. **Reopen với Jira:** ✅ ĐÃ XỬ LÝ ở code (graceful no-op + log cảnh báo khi không có transition);
   **còn lại vận hành:** xác nhận/bật transition Done→Open trong Jira workflow nếu muốn reopen thật.
6. **Attachment trong batch:** ảnh chưa được "đọc" nên segmentation có thể thiếu ngữ cảnh
   từ ảnh — hạn chế đã biết, xử lý ở phase vision sau.

## 16. Việc vận hành còn lại (không phải code)

- Đặt `AI_ENABLED_INBOXES`, `LLM_PRIMARY` + key + model **tool-calling** (vd Groq), embedding
  provider (Ollama/Gemini) cho RAG + Problem match.
- Chạy `npm run db:setup` (hoặc `prisma migrate deploy` + `scripts/setup-vector-indexes.sql`) để có
  2 migration mới + HNSW index `problems`.
- Bật `AI_AUTO_REPLY_ENABLED=true` khi sẵn sàng cho bot tự trả lời.
- Xác nhận Jira workflow cho phép transition Done→Open (reopen).
