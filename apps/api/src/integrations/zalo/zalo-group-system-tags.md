# Audit tag hệ thống trong tên group Zalo OA

> Nguồn: `zalo-groups.data.ts` (182 group). Mục tiêu: lấy **mã hệ thống** (STM/SWM/COS/…) từ **tag đầu tiên `[...]`** trong tên group, thay vì để LLM đoán — dùng cho **routing Jira** + **lọc RAG** theo hệ thống.
>
> Parser lấy chuỗi trong cặp `[...]` **đầu tiên** của tên, uppercase, bỏ khoảng trắng. Nếu khớp mã hệ thống hợp lệ → dùng; nếu không → fallback (LLM guess / default).

## 1. Tag hệ thống chuẩn (dùng trực tiếp)

| Tag | Số group | Sản phẩm | RAG tag (`KnowledgeBase.tags[1]`) | Jira system key |
|---|---|---|---|---|
| `STM` | 112 | Smart Transport Management | `STM` | (theo `JIRA_SYSTEM_PROJECT_MAP`) |
| `SWM` | 56 | Smart Warehouse Management | `SWM` | (theo `JIRA_SYSTEM_PROJECT_MAP`) |
| `COS` | 0 | Container Operating System | `COS` | (theo `JIRA_SYSTEM_PROJECT_MAP`) |

> COS không có group Zalo nào — chỉ xuất hiện trong classifier LLM. Giữ trong danh mục hợp lệ để inbox/nguồn khác vẫn dùng được.

## 2. Tag LẠ — quyết định mapping (đã chốt 2026-07-08)

Alias table áp trong parser:

| Tag lạ | Số | Group ví dụ | Quyết định | Lý do |
|---|---|---|---|---|
| `WMS` | 1 | `[WMS]-[NAM KHÔI - SLG]` (l.91) | **→ SWM** | Warehouse Management System = Smart Warehouse Management |
| `SSM` | 1 | `[SSM] [HOÀNG PHÚ - SLG]` (l.86) | **fallback** | Chưa rõ nghĩa; 1 group; không có KB riêng |
| `SOM` | 2 | `[SOM] [VITA]` (l.119), `[SOM] [COYOTE - SLG]` (l.154) | **fallback** | Có vẻ là hệ thống khác (COYOTE cũng có group `[SWM]` l.175); không có KB riêng → ép sẽ lọc rỗng, tệ hơn search-all |

> Alias table trong code chỉ có `WMS → SWM`. SSM/SOM cố tình KHÔNG map → rơi fallback. Khi Smartlog xác nhận SOM/SSM là sản phẩm thật + có KB, thêm vào `{STM,SWM,COS}` và tag KB tương ứng.

## 3. Tag ĐẦU là KHÁCH HÀNG, không phải hệ thống — thiếu mã hệ thống

Những group này bracket đầu tiên là tên khách, không phải mã hệ thống → parser sẽ **không** nhận ra → rơi về fallback. Nhiều khách trong số này có group KHÁC đã gắn đúng tag hệ thống (ghi chú bên dưới).

| Tag đầu | Group | Dòng | Ghi chú |
|---|---|---|---|
| `SYNGENTA- SLG` | `[SYNGENTA- SLG] Hỗ trợ STM_SWM` | 26 | Tên nói "STM_SWM" — dùng chung 2 HT, mơ hồ |
| `ABI - SLG` | `[ABI - SLG] Hỗ trợ tích hợp` | 83 | ABI khác: l.81/82/84 = STM, l.178 = SWM |
| `SGB - SLG` | `[SGB - SLG] Hỗ trợ tích hợp` | 94 | SGB khác: l.17/160/161 = SWM |
| `PVOIL-SLG` | `[PVOIL-SLG] Hỗ Trợ Đường Thuỷ` | 120 | PVOIL khác: l.100 = STM |
| `GTEXPRESS - SLG` | `[GTEXPRESS - SLG] Hỗ Trợ API` | 123 | GTEXPRESS khác: l.124 = STM |
| `HB HTE - SLG` | `[HB HTE - SLG] Hỗ Trợ Vận Tải` | 137 | "Vận Tải" → gợi ý STM |
| `PVFCCo-ODE` | `[PVFCCo-ODE] - Hỗ trợ hệ thống` | 173 | PVFCCo khác: l.37-44 = STM |
| _(không bracket)_ | `SLG & BAN KD - PB PHÚ MỸ` | 51 | Không có bracket nào |

> Các group "Hỗ trợ tích hợp / API" thường là kênh kỹ thuật, không gắn hệ thống — để fallback là hợp lý. Nhưng nếu muốn ép, phần lớn đoán được từ group cùng khách (cột Ghi chú).

## 4. Tag lỗi format nhưng vẫn nhận đúng

| Group | Dòng | Ghi chú |
|---|---|---|
| `[STM] MAINETTI - SLG] BILLING` | 88 | Thiếu `[` mở cho khách, nhưng tag đầu `[STM]` vẫn parse đúng |
| `[STM][FRT] - TEST` | 182 | Group test |

## 5. Quy tắc parser đề xuất

```
1. Lấy nội dung cặp [...] ĐẦU TIÊN trong tên group.
2. Chuẩn hoá: uppercase, trim, bỏ khoảng trắng thừa.
3. Nếu ∈ {STM, SWM, COS} → dùng.
4. Nếu ∈ alias table (SOM/SSM/WMS/… theo mục 2) → map rồi dùng.
5. Nếu không (tên khách / rỗng / không bracket) → trả null → fallback:
   - Ticket: issue.system (LLM) → inbox map → 'default'
   - RAG: 'default' = search toàn bộ (hành vi hiện tại)
```
