# Core RAG Upgrade 01

Nâng cấp lõi RAG + relearning cho chatbot CSKH (Zalo→Chatwoot→orchestrator→Jira).
Nguyên tắc chung: **không fine-tune · không bỏ người · fail-safe · mọi cờ default OFF + shadow trước**.

## Tài liệu
| File | Nội dung |
|---|---|
| [00-research-findings.md](./00-research-findings.md) | Deep-research nền (24 claim verified, repo/pattern OSS + link) |
| [01-plan.md](./01-plan.md) | Plan cấp cao P0–P2, phụ thuộc, open decisions |
| [02-spec-phaseA-retrieval-core.md](./02-spec-phaseA-retrieval-core.md) | **P0** — hybrid retrieval + CRAG 3-nhãn + re-query |
| [03-spec-phaseB-draft-judge-gate.md](./03-spec-phaseB-draft-judge-gate.md) | **P1** — LLM-judge căn chỉnh → gate KB draft (giữ người duyệt) |
| [04-spec-phaseC-knowledge-gap-and-memory.md](./04-spec-phaseC-knowledge-gap-and-memory.md) | **P2** — missing-knowledge signal + experience memory (optional) |

## Trạng thái (cập nhật 2026-07-12)
- ✅ Research + Plan + Spec A/B/C.
- ✅ **Phase A (P0) — ĐÃ CODE + DEPLOY + LIVE trên prod** (commit `46c760a`). Hybrid + CRAG active (`RAG_HYBRID_ON_ANSWER=true`, `RAG_CRAG_GATE_ENABLED=true`, `RAG_CRAG_SHADOW=false`, `REQUERY_MAX=1`). Validate live 3 ca (correct/incorrect). LLM chain = `nine` (Claude Sonnet 4.6).
- ✅ **Bonus đã làm+deploy** (phát sinh khi test A): bỏ fallback embedding chéo-không-gian; fix `classifyReply` (câu hỏi không bị đọc thành "Không"); timeout ticket-confirmation (nhắc sau 30' → đóng sau +15', cờ `TICKET_CONFIRM_TIMEOUT_ENABLED=true`); nối `nine`+vision.
- ⬜ **Phase B (P1)** — spec xong, CHƯA code. Là bước tiếp theo (432 learned draft tồn, 0 approved, relearning đang chạy).
- ⬜ **Phase C (P2)** — spec xong, chưa code. C2 (missing-knowledge) làm được ngay (28 open gaps).
- ⏭️ **C1 (khôi phục oa_send Zalo) → tách Upgrade_02.**
- 🔧 Loose ends: đặt `LLM_FALLBACK` sống (zai chết); bỏ `SLA_ALERT_MIN_RAISED_AT` sau triage backlog SLA; test vision bằng ảnh thật.

## Thứ tự ship
`A (P0)` ✅done → `B (P1)` ⬜next → `C2 (P2, read-only)` → `C3 (exploratory)`.
Mỗi phase: deploy cờ OFF (hành vi cũ) → bật shadow → active → rollback = tắt cờ.
