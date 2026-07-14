# Core RAG Upgrade 01 — Nghiên cứu nền (RAG + Relearning + Multi-agent)

> Nguồn: deep-research 2026-07-10 — 27 nguồn → 128 claim → verify đối kháng 25 → **24 xác nhận (đều 3-0), 1 bị bác**.
> Bối cảnh áp dụng: chatbot CSKH tiếng Việt Zalo→Chatwoot→orchestrator→Jira; RAG pgvector + bge-m3 (1024d);
> orchestrator 2 tầng (Tier-1 pipeline xác định + Tier-2 LLM router function-calling); vòng relearning bắt Q/A của ASM → KB draft chờ duyệt.

---

## TL;DR — nên "đánh cắp" gì trước
Không bê nguyên repo nào. Học **pattern rời**, ghép vào kiến trúc 2 tầng sẵn có. Ưu tiên:
1. **Cổng corrective-retrieval kiểu CRAG** cho Tier-1 (3 nhãn → sửa lỗi/escalate thay vì trả lời sai).
2. **LLM-judge đã căn chỉnh** (DeepEval/Ragas) làm gate tự động cho KB draft, giữ nguyên bước người duyệt.
3. **Mở rộng tín hiệu relearning** theo Airbnb (không chỉ bắt Q/A).

Kết luận khớp quyết định cũ: **hướng đúng không phải fine-tune, mà là vòng lặp eval-driven human-in-the-loop.**

---

## 1. Retrieval nhiều tầng — vá vào Tier-1 RAG reply

### CRAG — Corrective RAG (khuyến nghị #1)
- Nguồn: `https://arxiv.org/pdf/2401.15884` · `https://github.com/HuskyInSalt/CRAG`
- **Ý tưởng:** retrieval evaluator chấm độ liên quan tài liệu↔query → gán **Correct / Ambiguous / Incorrect** → hành động tương ứng **trước khi generate**.
- **Áp dụng:** `chat.service.ts` đã có LLM-judge `RELEVANCE: yes|no` (bản CRAG 2 nhãn thô). Nâng **3 nhãn** + hành động: Correct→trả lời; Ambiguous→re-query rồi search lại; Incorrect→không bịa, `escalateToHuman` + ghi knowledge-gap.
- **Đánh đổi:** evaluator gốc T5-large fine-tuned + bước web-search — **bỏ cả hai**; thay bằng prompted LLM gate + re-query/escalate (KB nội bộ, không web search).

### Self-RAG
- Nguồn: `https://github.com/AkariAsai/self-rag` · `https://arxiv.org/abs/2310.11511`
- **Ý tưởng:** (1) on-demand quyết định có cần retrieve không (bỏ qua smalltalk); (2) tự phê bình theo 3 khía cạnh **isRel / isSup(grounded) / isUse**.
- **Áp dụng:** dùng 3 khía cạnh này làm rubric cho LLM-gate thay yes/no. "isSup" = chốt chống bịa.
- **Đánh đổi:** bản gốc train reflection tokens → xấp xỉ bằng prompt.

---

## 2. Multi-agent orchestration — formal hóa Tier-2

### LangGraph Supervisor
- Nguồn: `https://github.com/langchain-ai/langgraph-supervisor-py`
- Kiến trúc **supervisor → N worker** qua **tool-based handoff** = đúng cơ chế function-calling Tier-2 hiện có. Cần **formal hóa**, không viết lại.

### Onyx (tiền thân Danswer) — tham chiếu production
- Nguồn: `https://github.com/onyx-dot-app/onyx`
- **Hybrid index (keyword+vector)** + agents; flow **Deep Research** đa bước. Đáng học: **hybrid retrieval** (bạn đã có `HybridSearchService` RRF nhưng *chưa dùng* trên đường answer → quick win) + **permission-aware retrieval** hợp multi-tenant.
- **Cảnh báo:** Deep Research (~8 chu kỳ LLM) quá nặng cho CSKH realtime — chỉ tham khảo.

### Survey Agentic RAG 2025
- Nguồn: `https://arxiv.org/abs/2501.09136` — bản đồ 4 pattern (reflection, planning, tool use, multi-agent) để chọn pattern có chủ đích.

---

## 3. Relearning / continual learning

### Self-improvement KHÔNG cần fine-tune (bộ nhớ ngữ cảnh)
- **Reflexion** `https://github.com/noahshinn/reflexion` — tự phản tư bằng ngôn ngữ, lưu episodic memory.
- **Letta/MemGPT** `https://github.com/letta-ai/letta` — bộ nhớ phân tầng tự sửa.
- **CER (Contextual Experience Replay)** `https://arxiv.org/pdf/2506.06698` — memory buffer training-free (+51% tương đối trên WebArena, author-reported).
- **Áp dụng:** "experience memory" cho orchestrator (nhớ pattern đã giải quyết) — **bổ sung**, không thay vòng duyệt KB.

### Hai paper CSKH production — quan trọng nhất
- **Nubank (100M user)** `https://arxiv.org/html/2606.08867v1`: đòn bẩy chính là **vòng lặp đóng eval-driven** — *"chất lượng pipeline đánh giá quyết định tốc độ lặp"* + HITL escalation theo confidence.
- **Airbnb — Agent-in-the-Loop** `https://arxiv.org/pdf/2510.06674`: bắt **4 loại tín hiệu** từ nhân viên nhúng vận hành: (1) adoption+lý do; (2) pairwise preference; (3) relevance check; (4) missing-knowledge. Pilot +11.7% recall@75, +8.4% helpfulness.
- **Áp dụng:** relearning hiện chỉ bắt Q/A ASM → mở rộng bắt #1 (từ shadow-eval `AiDraftReview`) và #4 (từ knowledge-gap).
- ⚠️ Ràng buộc riêng: câu trả lời người thật nằm ở **oa_send Zalo events (đã drop)**, không ở Chatwoot — cần khôi phục nguồn này.

---

## 4. Cổng chất lượng draft KB trước khi index

### DeepEval + Ragas
- Nguồn: `https://github.com/confident-ai/deepeval` · `https://docs.ragas.io/en/stable/howtos/applications/align-llm-as-judge/`
- **DeepEval:** G-Eval (LLM-judge tiêu chí tùy biến) + metric RAG (Faithfulness, Answer Relevancy, Contextual Precision/Recall).
- **Ragas:** *"judge lệch = la bàn chỉ sai hướng"* — **phải căn chỉnh judge với nhãn người trước khi tin**; cải thiện bằng **sửa prompt (không fine-tune)**: 75.6%→86.9% alignment (n=160, gpt-4o-mini).
- **Áp dụng (ĐÍNH CHÍNH — xem spec 03):** judge cho **KB learned draft** phải căn chỉnh với **nhãn approve/reject của NGƯỜI trên chính learned draft**, **KHÔNG phải shadow-eval** (`AiDraftReview` chấm *câu trả lời AI cho khách* — đối tượng khác). Prod đang ~0 nhãn approve → judge chạy **shadow trước** để thu nhãn, rồi mới làm **gate tự động** cho KB draft (giảm tải triage 400+ draft). *(Ghi ban đầu nhầm shadow-eval là gold — đã sửa.)*
- **Cảnh báo:** "G-Eval human-like" là marketing (Spearman ~0.514, self-enhancement bias); demo Ragas n=160.

---

## ⚠️ Caveat & điều bị bác
- Nhiều pattern gốc cần fine-tune (Self-RAG tokens, CRAG T5) → thay bằng prompted gate: đánh đổi độ chính xác **chưa đo trên tiếng Việt**.
- Mọi con số hiệu quả (CER +51%, Airbnb +11.7%, Ragas +11đ) là author/tutorial-reported, dataset nhỏ/domain khác — **không bảo chứng cho tiếng Việt/Zalo**.
- **1 claim BỊ BÁC (0-3):** con số Cohen's kappa 0.745/0.895 của "GEPA reflective prompt optimization" — **không dùng làm căn cứ**.

### Câu hỏi mở
- Ánh xạ điểm similarity bge-m3 (~0.55–0.68) sang 3 nhãn CRAG và ngưỡng escalate?
- Bao nhiêu nhãn ASM đủ để tin LLM-judge trước khi bật gate tự động; ai giữ bộ nhãn vàng?
- 4 tín hiệu Airbnb bắt được tới đâu từ Chatwoot/Zalo hiện có (câu trả lời người ở oa_send đã drop)?

---

## 🎯 Roadmap (nguồn gợi ý ban đầu — spec là bản chốt; trạng thái cập nhật 2026-07-12)

| Ưu tiên | Việc | Chạm code | Trạng thái |
|---|---|---|---|
| P0 (quick win) | Bật `HybridSearchService` (RRF) trên đường answer thay vector thuần | `chat.service.ts` | ✅ LIVE |
| P0 | Nâng LLM-gate 2 nhãn → **3 nhãn CRAG** + escalate khi Incorrect | `chat.service.ts` | ✅ LIVE |
| P1 | Căn chỉnh 1 LLM-judge (gold = **approve/reject của người** trên learned draft, **KHÔNG phải shadow-eval** — xem đính chính spec 03) → gate KB draft | `knowledge-learning.service.ts` (+ judge mới) | ⬜ Phase B |
| P1 | Bắt tín hiệu "adoption/sửa/bỏ" từ shadow-eval (`AiDraftReview`) feed lại relearning | `relearning/` | ⬜ Phase B3 |
| P2 | Missing-knowledge signal (`knowledge_gaps` → dashboard) | `knowledge-gap` + controller mới | ⬜ Phase C2 |
| P2 | Khôi phục nguồn câu trả lời người (oa_send Zalo) cho relearning | Zalo webhook | ⏭️ Upgrade_02 |
| P2 (tham khảo) | Formal hóa Tier-2 theo supervisor pattern nếu số tool tăng | `router-agent.service.ts` | ⬜ tuỳ chọn |

---

## Toàn bộ nguồn primary đã verify
- CRAG: arxiv 2401.15884 · github.com/HuskyInSalt/CRAG
- Self-RAG: github.com/AkariAsai/self-rag · arxiv 2310.11511
- LangGraph supervisor: github.com/langchain-ai/langgraph-supervisor-py
- Onyx: github.com/onyx-dot-app/onyx
- Agentic RAG survey: arxiv 2501.09136
- Reflexion: github.com/noahshinn/reflexion · arxiv 2303.11366
- Letta: github.com/letta-ai/letta
- CER: arxiv 2506.06698
- Nubank eval-driven: arxiv 2606.08867v1
- Airbnb Agent-in-the-Loop: arxiv 2510.06674
- DeepEval: github.com/confident-ai/deepeval
- Ragas align-judge: docs.ragas.io/en/stable/howtos/applications/align-llm-as-judge/
