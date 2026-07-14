# RAG Inbox-Based System Routing

## Mục tiêu
Thay vì dùng keyword detection phức tạp để đoán system, tận dụng `chatwoot_inbox_id` đã có sẵn để route RAG search vào đúng KB pool.

## Hiện trạng
- `CHATWOOT_INBOX_SYSTEM_MAP` env var: `{"2":"STM","3":"SWM","6":"COS","7":"SWM","10":"SWM","11":"STM","12":"COS"}`
- `ticket-scheduler.service.ts` đã dùng mapping này (line 334)
- `chat.service.ts` nhận `system` param và truyền vào vector search (line 84)
- `rag.controller.ts` dùng keyword detection + excludeSystem logic phức tạp
- Frontend playground cho user chọn system thủ công

## Vấn đề
- RAG search không biết conversation thuộc inbox nào -> phải đoán bằng keywords
- Keyword detection 93% accuracy nhưng phức tạp, cần maintain keyword lists
- Training docs vẫn gây noise cho generic queries

## Giải pháp
Khi search RAG từ context conversation -> lấy `chatwoot_inbox_id` -> map sang system -> filter KB pool.

## Phases

### Phase 1: Simplify RAG Controller
- [x] Status: TODO
- Đơn giản hóa `rag.controller.ts`:
  - Nhận `system` param trực tiếp từ caller (đã có)
  - Nếu có `system` -> filter vào pool đó
  - Nếu không có `system` -> search all (giữ nguyên)
  - Xóa keyword detection logic khỏi search flow chính
- File: `apps/api/src/modules/rag/rag.controller.ts`

### Phase 2: Add Inbox-System Resolution Service
- [x] Status: TODO
- Tạo service nhỏ đọc `CHATWOOT_INBOX_SYSTEM_MAP` và resolve inbox -> system
- Dùng chung config đã có trong ticket-scheduler (DRY)
- File: `apps/api/src/integrations/chatwoot/chatwoot-inbox-system.service.ts`

### Phase 3: Wire Conversation Context vào RAG Search
- [x] Status: TODO
- Khi chat/search từ conversation context:
  - Lấy `chatwoot_inbox_id` từ conversation
  - Map sang system via Phase 2 service
  - Truyền `system` vào RAG search
- Files:
  - `apps/api/src/ai-engine/chat.service.ts` (đã nhận system)
  - `apps/api/src/ai-engine/chat.controller.ts` (cần nhận conversationId)
  - Frontend conversation page (cần truyền conversationId hoặc system)

### Phase 4: Cleanup
- [x] Status: TODO
- SystemDetectionService giữ lại nhưng chỉ dùng làm fallback cho direct search (không có conversation context)
- Xóa excludeSystem logic phức tạp
- Update test script

## Files to modify
1. `apps/api/src/modules/rag/rag.controller.ts` - simplify search logic
2. `apps/api/src/integrations/chatwoot/chatwoot-inbox-system.service.ts` - NEW, shared service
3. `apps/api/src/ai-engine/chat.controller.ts` - accept conversationId
4. `apps/api/src/ai-engine/chat.service.ts` - resolve system from conversation
5. `apps/api/src/scheduler/ticket-scheduler.service.ts` - reuse shared service (DRY)
6. `apps/web/src/routes/_authenticated/conversations.$id.tsx` - pass system/conversationId

## Success Criteria
- Conversation-based search: 100% accuracy (inbox mapping = ground truth)
- Direct search (no conversation): giữ >= 93% (fallback keyword detection)
- Giảm complexity: xóa bỏ excludeSystem, Training penalty, reranking hacks
- Không thay đổi embedding data
