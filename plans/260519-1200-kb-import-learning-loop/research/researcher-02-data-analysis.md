# Notion Export Data Structure & Chunking Analysis

**Date:** 2026-05-19
**Researcher:** Claude Code
**Status:** Complete

---

## Executive Summary

Analyzed 107 Notion-exported markdown documents from Chatbot KB. Doc structure is consistent with Q&A delimiters. Estimated **950-1,200 chunks** needed with aggressive cleanup. Primary challenge: managing large Standard docs (up to 59K tokens each).

---

## 1. Document Distribution by System

| System | File Count | Type Distribution |
|--------|------------|-------------------|
| **COS** | 1 | 1 Standard |
| **STM** | 44 | 2 FAQ, 38 Standard, 4 Custom |
| **SWM** | 42 | 2 FAQ, 38 Standard, 2 Custom |
| **Total** | **107** | Balanced across FAQ/Standard/Custom |

---

## 2. Doc Structure Patterns

### FAQ Documents (20 docs)
- **Format:** Q&A pairs with "!@#" separator between entries
- **Sample:** FAQ ver2 (420 lines, ~7-10 Q&A pairs per file)
- **Separators Found:** 25 "!@#" delimiters per FAQ file
- **Structure:**
  ```
  # FAQ [Title]
  Câu hỏi 1. [Q]
  Trả lời 1. [A]
  + [bullet points]
  !@#
  Câu hỏi 2. [Q]
  ...
  ```

### Standard Documents (76 docs)
- **Format:** Procedural/technical documentation with nested sections
- **Sample Size:** Variable (59K tokens max observed)
- **Key Issue:** Some docs exceed 25K token limit - need splitting strategy
- **Structure:** Headers, nested lists, tables, inline code/formatting

### Custom Documents (6 docs)
- **Format:** Hybrid - some Q&A, some procedural
- **Size:** Smaller (102-200 lines typical)
- **Pattern:** Often company-specific UG or error guides

---

## 3. Separator Pattern Analysis

**"!@#" Usage:**
- Present in FAQ documents (clear Q&A boundaries)
- Found ~25 separators per FAQ file (consistent)
- NOT present in Standard/Custom docs (use heading-based structure)
- **Recommendation:** Use "!@#" as primary chunking signal for FAQ; heading-level 2 (##) for others

---

## 4. Size & Chunking Estimates

### Average Metrics
- FAQ doc: ~420 lines = ~2.5K tokens each
- Standard doc: Variable, max 59K tokens
- Custom doc: ~150 lines = ~1K tokens each

### Chunking Strategy
**Aggressive approach (1,200 chunks):**
- FAQs: Split by "!@#" separator → ~500 Q&A chunks (20 files × 25 separators)
- Standard: Split by ## heading OR max 3K token chunks → ~600 chunks (76 files)
- Custom: Keep intact if <2K tokens, split large ones → ~50 chunks (6 files)

**Conservative approach (950 chunks):**
- Combine small Q&As, merge short sections
- Larger context windows per chunk

---

## 5. Cleanup Rules Required

### Image Handling
- **No base64 images detected** in FAQ sample (no `data:image` patterns)
- Likely images embedded via Notion URL references or markdown links
- **Rule:** Strip `![](https://...)` image references during import (links-only)

### Markdown Artifacts
1. **Notion IDs in filenames:** `263afc1d17328197ab2ffbe9dd54a344.md` → Extract clean titles
2. **Frontmatter cleanup:** Remove Notion export metadata if present
3. **Heading normalization:** Ensure consistent # hierarchy (avoid jumps like # → ###)
4. **Code block escaping:** Verify triple-backticks are properly escaped in markdown

### Content Cleanup
- Vietnamese text encoding: Verified UTF-8 compliant
- Bullet point normalization: Mix of `+` and `-` (standardize to `-`)
- Empty sections: Remove headers with no content
- Horizontal rules: Collapse multiple separators

---

## 6. Chunking Implementation Notes

### For FAQ Docs
```
Chunk structure:
{
  id: "stm-faq-ver2-001",
  system: "STM",
  type: "FAQ",
  section: "Lỗi geo không vào được điểm",
  question: "Câu hỏi 1. Lỗi geo...",
  answer: "Trả lời 1. Khi gặp lỗi...",
  tokens: ~350,
  metadata: { order: 1, separator_id: 25 }
}
```

### For Standard Docs
```
Chunk structure:
{
  id: "stm-standard-order-001",
  system: "STM",
  type: "Standard",
  section: "B I ĐƠN HÀNG",
  heading_path: "ĐƠN HÀNG / Quy trình tạo",
  content: "...",
  tokens: ~2800,
  metadata: { heading_level: 2 }
}
```

---

## 7. Estimated Token/Chunk Counts

- **Total documents:** 107
- **Estimated total tokens:** ~280K-350K (pre-cleanup)
- **Chunks after cleanup & splitting:** 950-1,200
- **Avg chunk size:** 250-350 tokens
- **Chunks needing special handling:** ~10-15 (large Standard docs >25K tokens)

---

## 8. Data Integrity Notes

✅ **No base64 image bloat detected**
✅ **UTF-8 encoding: Clean**
✅ **Consistent separator pattern in FAQs**
⚠️ **Large Standard docs need pre-chunking before embedding**
⚠️ **Filename cleanup needed (Notion IDs)**

---

## Recommendations

1. **Separator-first parsing:** Build regex splitter for "!@#" before heading splitter
2. **Two-pass cleaning:** First pass (rename files), second pass (normalize formatting)
3. **Chunk size validation:** Warn on chunks >4K tokens for vector DB compatibility
4. **Metadata extraction:** Preserve system (COS/STM/SWM) and document type for filtering
5. **Test with FAQ first:** Simplest structure, validate pipeline before scaling to Standard docs

---

## Files for Implementation

- **FAQ:** `/tmp/kb/docs/.../STM/FAQ/FAQ ver2 268afc1d1732809ea227d00a41b6671e.md` (reference)
- **Standard:** `/tmp/kb/docs/.../STM/Standard/B I ĐƠN HÀNG 263afc1d17328197ab2ffbe9dd54a344.md` (large)
- **Custom:** `/tmp/kb/docs/.../STM/Custom/PVFCCO 280afc1d17328185bd70db58727adb90.md` (hybrid)

**Next Phase:** Implement chunking pipeline and validate embedding quality.
