# TMS – Quy Trình Hỗ Trợ Vận Hành Hệ Thống

> Tài liệu: **SLA STM-STD** — Smartlog (Smart · Logistics · Platform)
> Công ty Cổ phần Giải pháp Chuỗi cung ứng Smartlog
> Nội dung được trích xuất nguyên văn từ bộ slide gốc, bám sát tài liệu.

---

## NỘI DUNG

- **I. THÔNG TIN CHUNG**
- **II. GÓI DỊCH VỤ CUNG CẤP**
- **III. CÁC BƯỚC THỰC HIỆN HỖ TRỢ**
- **IV. KẾ HOẠCH NÂNG CẤP HỆ THỐNG**
- **V. THÔNG TIN LIÊN HỆ**

---

## I. THÔNG TIN CHUNG

### 1. Mục đích

- Triển khai nguyên tắc, quy trình hỗ trợ vận hành phần mềm.
- Hướng dẫn cách xử lý các yêu cầu và sự cố trên phần mềm.

### 2. Phạm vi và đối tượng áp dụng

**2.1. Phạm vi**

- Áp dụng cho hoạt động xử lý các yêu cầu và sự cố trên phần mềm.

**2.2. Đối tượng áp dụng**

- Người sử dụng, quản lý và hỗ trợ liên quan đến phần mềm Smartlog.
- Công ty Cổ phần Giải pháp Chuỗi cung ứng Smartlog.

### 3. Định nghĩa

- **Phần mềm quản lý vận tải (TMS – Transport Management System).**
- **End user:** là tất cả những cá nhân có tài khoản và sử dụng trực tiếp hệ thống phần mềm.
- **Key user:** là những người nắm rõ nghiệp vụ vận hành, thực hiện xem xét, kiểm tra, theo dõi và đưa ra hướng xử lý các yêu cầu/sự cố.
- **Yêu cầu "how to":** là những yêu cầu liên quan đến cách thực hiện một thao tác nghiệp vụ, cách sử dụng tính năng của phần mềm hệ thống, hoặc những câu hỏi liên quan khác đến tính năng của phần mềm.

---

## II. GÓI DỊCH VỤ CUNG CẤP

### 1. Phân loại các yêu cầu/sự cố, trách nhiệm thực hiện

Việc phân loại các yêu cầu/sự cố, trách nhiệm thực hiện theo **Bảng 1** bên dưới.

#### Bảng 1. Các yêu cầu/sự cố và trách nhiệm thực hiện

| STT | Phân loại yêu cầu và sự cố | Thực hiện gửi các yêu cầu/sự cố bởi | Biểu mẫu áp dụng | Phương tiện trao đổi (theo ưu tiên 1→3) | Thực hiện tiếp nhận bởi | Yêu cầu phê duyệt trước bởi | Phương tiện trao đổi | Thực hiện giải quyết bởi | Thực hiện theo |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Yêu cầu về Master Data / điều chỉnh phiếu in | Người trực tiếp sử dụng phần mềm | Có (biểu mẫu Excel) | 1. Nhóm Zalo<br>2. Email nội bộ | Key User | Không | – | Key User | Hướng dẫn User guide của Smartlog |
| 2 | Yêu cầu "How to" | Người trực tiếp sử dụng phần mềm | – | 1. Nhóm Zalo<br>2. Email nội bộ | Key User | Không | – | Key User | Hướng dẫn User guide của Smartlog |
| 3 | Lỗi hệ thống, lỗi thao tác **không ảnh hưởng** đến dữ liệu trên hệ thống | Người trực tiếp sử dụng phần mềm | – | 1. Nhóm Zalo<br>2. Email nội bộ | Key User | Không | 1. Chatwoot<br>2. Email Smartlog | Smartlog | – |
| 4 | Yêu cầu điều chỉnh dữ liệu trên hệ thống | Người trực tiếp sử dụng phần mềm | – | 1. Email nội bộ bên sử dụng hệ thống | Key User | Trưởng BP, Quản lý phòng ban đang sử dụng phần mềm | 1. Email Smartlog | Smartlog | – |
| 5 | Yêu cầu tạo tài khoản / thay đổi phân quyền | Người trực tiếp sử dụng phần mềm | Có (biểu mẫu Excel) | 1. Email nội bộ bên sử dụng hệ thống | Key User | Trưởng BP, Quản lý phòng ban đang sử dụng phần mềm | – | Key User | Hướng dẫn User guide của Smartlog |
| 6 | Yêu cầu điều chỉnh logic của tính năng hiện có | Người trực tiếp sử dụng phần mềm | – | 1. Email nội bộ bên sử dụng hệ thống | Key User | Trưởng BP, Quản lý phòng ban đang sử dụng phần mềm | 1. Email Smartlog | Smartlog | – |

> **Trong đó:** Trưởng BP = Trưởng Bộ phận sử dụng phần mềm.

---

### 2. Thời gian thực hiện

Thời gian thực hiện xử lý các yêu cầu/sự cố theo **Bảng 2** bên dưới.

#### Phân loại độ ưu tiên sự cố

| Độ ưu tiên | Định nghĩa | Sự cố điển hình |
|---|---|---|
| **1 – Rất khẩn cấp** *(Very Urgent)* | • Hệ thống hoặc tài nguyên quan trọng gặp sự cố gây ra tác động lớn đến hoạt động kinh doanh.<br>• Hoặc đã xảy ra vi phạm bảo mật ảnh hưởng đến bí mật kinh doanh. | • Hệ thống không thể sử dụng được.<br>• Tất cả User không thể đăng nhập vào hệ thống.<br>• Tất cả user không thể thực hiện qui trình nghiệp vụ chính. |
| **2 – Khẩn cấp** *(Urgent)* | Các ứng dụng riêng lẻ và một số chức năng nhất định bị gián đoạn hoặc chậm. Tác động đến hoạt động kinh doanh ở mức vừa phải và cần được giải quyết ngay trong ngày. | • Nhiều hơn 1 người dùng không thể thao tác.<br>• Nhiều hơn 1 người dùng không thể thực hiện qui trình nghiệp vụ chính.<br>• Một người dùng không thể thực hiện qui trình nghiệp vụ chính và một số chức năng không hoạt động hoàn chỉnh ảnh hưởng lớn đến các qui trình nghiệp vụ chính. |
| **3 – Bình thường** *(Normal)* | • Các sự cố không thuộc ưu tiên 1 và 2.<br>• Các ứng dụng riêng lẻ và một số chức năng hạn chế bị gián đoạn. Có phương án giải quyết tạm thời. Các ứng dụng hoặc chức năng nhỏ gặp sự cố gây ra tác động kinh doanh thấp.<br>• Các sự cố liên quan đến môi trường phát triển và thử nghiệm (không liên quan đến môi trường vận hành thực tế). | • Một người dùng không thể thao tác.<br>• Một người dùng không thể thực hiện qui trình nghiệp vụ chính.<br>• Một số chức năng không hoạt động hoàn chỉnh, nhưng không ảnh hưởng lớn đến các qui trình nghiệp vụ chính. |
| **4 – Thấp** *(Low)* | Các sự cố không thuộc ưu tiên 1, 2 và 3. Ví dụ:<br>• Các chức năng riêng lẻ như các báo cáo ít quan trọng, ứng dụng văn phòng hoặc các chức năng khác bị gián đoạn gây ra tác động kinh doanh rất nhỏ hoặc không có tác động tới hoạt động kinh doanh.<br>• Sự cố không liên tục ảnh hưởng đến một người dùng, nhưng có giải pháp thay thế.<br>• Các yêu cầu "How to". | • Yêu cầu truy vấn thông tin.<br>• Lập kế hoạch cho công việc dự án. |

---

#### Bảng 2. Thời gian thực hiện xử lý các yêu cầu/sự cố — GÓI DỊCH VỤ TIÊU CHUẨN

**a) Thời gian cung cấp dịch vụ: 24/07**

| Phân loại | Type | Thời gian phản hồi (Response Time) | Thời gian giải quyết (Resolution Time) |
|---|---|---|---|
| Sự cố / Trouble | Rất Khẩn cấp / Very Urgent | Ngay lập tức (thông qua hot line) | 4 giờ |

**b) Thời gian cung cấp dịch vụ: Trong giờ hành chính**

| Phân loại | Type | Thời gian phản hồi (Response Time) | Thời gian giải quyết (Resolution Time) |
|---|---|---|---|
| Sự cố / Trouble | Khẩn Cấp / Urgent | Ngay lập tức (thông qua hot line) | 8 giờ |
| Sự cố / Trouble | Bình thường / Normal | 4 giờ | 36 giờ |
| Sự cố / Trouble | Thấp / Low | 8 giờ | 15–20 ngày |
| Yêu cầu / Request | Tất cả các yêu cầu / All requests | 8 giờ | Thỏa thuận giữa người yêu cầu và Smartlog |

**c) Thời gian cung cấp dịch vụ: Ngoài giờ hành chính**

| Phân loại | Type | Thời gian phản hồi (Response Time) | Thời gian giải quyết (Resolution Time) |
|---|---|---|---|
| Sự cố / Trouble | Khẩn Cấp / Urgent | Ngay lập tức (thông qua hot line) | 16 giờ |
| Sự cố / Trouble | Bình thường / Normal | Trong ngày tiếp theo | 36 giờ |
| Sự cố / Trouble | Thấp / Low | Trong ngày tiếp theo | 15–20 ngày |
| Yêu cầu / Request | Tất cả các yêu cầu / All requests | Trong ngày tiếp theo | Thỏa thuận giữa người yêu cầu và Smartlog |

**d) Thời gian cung cấp dịch vụ: Ngày nghỉ lễ / tết quốc gia Việt Nam**

| Phân loại | Type | Thời gian phản hồi (Response Time) | Thời gian giải quyết (Resolution Time) |
|---|---|---|---|
| Sự cố / Trouble | Khẩn Cấp / Urgent | Ngay lập tức (thông qua hot line) | 16 giờ |
| Sự cố / Trouble | Bình thường / Normal | Trong ngày tiếp theo sau lễ | 36 giờ |
| Sự cố / Trouble | Thấp / Low | Trong ngày tiếp theo sau lễ | 15–20 ngày |
| Yêu cầu / Request | Tất cả các yêu cầu / All requests | Trong ngày tiếp theo sau lễ | Thỏa thuận giữa người yêu cầu và Smartlog |

> **Thời gian giải quyết:** Được định nghĩa là khoảng thời gian từ lúc Sự cố được tiếp nhận đến lúc được giải quyết.
>
> **Giờ hành chính:** 8h30 – 18h00, từ Thứ 2 đến Thứ 7 hàng tuần.

---

## III. CÁC BƯỚC THỰC HIỆN HỖ TRỢ

### 1. Đối với yêu cầu về Master Data, điều chỉnh mẫu phiếu in

**Luồng xử lý:**
`Yêu cầu Master Data / điều chỉnh mẫu phiếu in` → `Người trực tiếp sử dụng phần mềm` → `Key user tiếp nhận` → `Key user giải quyết` → `Key user thông báo hoàn thành` → `Kết thúc`

- **Bước 1:** Người trực tiếp sử dụng phần mềm gửi yêu cầu Master Data / điều chỉnh mẫu phiếu in đến Key user theo Biểu mẫu và phương tiện trao đổi như Bảng 1.
- **Bước 2:** Key user tiếp nhận và xét duyệt yêu cầu.
- **Bước 3:** Key user giải quyết.
- **Bước 4:** Key user hoàn thành và thông báo kết quả đến bên liên quan.

---

### 2. Đối với yêu cầu "How to"

**Luồng xử lý:**
`Yêu cầu How to` → `Người sử dụng gửi yêu cầu` → `Key user tiếp nhận` → `Key user giải quyết` → `Key user thông báo hoàn thành` → `Kết thúc`

- **Bước 1:** Người sử dụng gửi các yêu cầu qua phương tiện trao đổi như Bảng 1 đến Key user khi có yêu cầu về "How to".
- **Bước 2:** Key user tiếp nhận và phản hồi thông tin trong thời gian quy định của Bảng 2, tại mục II.
- **Bước 3:** Key user giải quyết và hoàn thành trong thời gian quy định của Bảng 2, tại mục II.
- **Bước 4:** Key user thông báo kết quả đến các bên liên quan.

---

### 3. Đối với lỗi thao tác, lỗi hệ thống KHÔNG ảnh hưởng dữ liệu trên hệ thống

**Luồng xử lý:**
`Lỗi thao tác, lỗi hệ thống` → `Người sử dụng gửi yêu cầu` → `Key user tiếp nhận` → `Smartlog giải quyết` → `Smartlog thông báo hoàn thành` → `Kết thúc`

- **Bước 1:** Người sử dụng gửi các yêu cầu qua phương tiện trao đổi như Bảng 1 đến Smartlog (+ Key user) khi có lỗi thao tác, lỗi hệ thống.
- **Bước 2:** Key user tiếp nhận, xét duyệt và phản hồi thông tin trong thời gian quy định của Bảng 2, tại mục II. Chuyển yêu cầu đến Smartlog giải quyết.
- **Bước 2 (Smartlog):** Smartlog tiếp nhận và phản hồi thông tin trong thời gian quy định của Bảng 2, tại mục II.
- **Bước 3:** Smartlog giải quyết và hoàn thành trong thời gian quy định của Bảng 2, tại mục II.
- **Bước 4:** Smartlog thông báo kết quả đến các bên liên quan.

> *Lưu ý: Tài liệu gốc ghi hai mục "Bước 2" (một cho Key user, một cho Smartlog) — giữ nguyên theo bản gốc.*

---

### 4. Đối với lỗi thao tác, lỗi hệ thống ẢNH HƯỞNG dữ liệu trên hệ thống

**Luồng xử lý:**
`Lỗi thao tác, lỗi hệ thống` → `Người trực tiếp sử dụng phần mềm gửi yêu cầu` → `Trưởng BP, Quản lý phòng ban phê duyệt` → `Key user tiếp nhận` → `Smartlog giải quyết` → `Smartlog thông báo hoàn thành` → `Kết thúc`

- **Bước 1:** Người trực tiếp sử dụng phần mềm gửi các yêu cầu qua phương tiện trao đổi như Bảng 1 đến Trưởng BP, Quản lý phòng ban xem xét và phê duyệt.
- **Bước 2:** Key user tiếp nhận thông tin và phản hồi trong thời gian quy định của Bảng 2, tại mục II. Chuyển yêu cầu đến Smartlog giải quyết.
- **Bước 3:** Smartlog giải quyết và hoàn thành trong thời gian quy định của Bảng 2, tại mục II.
- **Bước 4:** Smartlog thông báo kết quả đến các bên liên quan.

---

### 5. Đối với yêu cầu tạo tài khoản, tạo chủ hàng, thay đổi phân quyền

**Luồng xử lý:**
`Yêu cầu tài khoản, tạo chủ hàng, phân quyền` → `Trưởng BP, Quản lý phòng ban gửi yêu cầu` → `Key user tiếp nhận` → `Key user giải quyết` → `Key user thông báo hoàn thành` → `Kết thúc`

- **Bước 1:** Trưởng bộ phận, quản lý phòng ban đang sử dụng phần mềm gửi các yêu cầu qua phương tiện trao đổi như Bảng 1 đến Key user.
- **Bước 2:** Key user tiếp nhận và phản hồi thông tin trong thời gian quy định của Bảng 2, tại mục II.
- **Bước 3:** Key user giải quyết và hoàn thành trong thời gian quy định của Bảng 2, tại mục II.
- **Bước 4:** Key user thông báo kết quả đến các bên liên quan.

---

### 6. Đối với yêu cầu điều chỉnh logic tính năng, bổ sung tính năng

**Luồng xử lý:**
`Yêu cầu điều chỉnh logic, bổ sung tính năng` → `End user gửi yêu cầu` → `Key user tiếp nhận, phê duyệt` → `Smartlog giải quyết` → `Smartlog thông báo hoàn thành` → `Kết thúc`

- **Bước 1:** Trưởng bộ phận, quản lý phòng ban đang sử dụng phần mềm gửi các yêu cầu qua phương tiện trao đổi như Bảng 1 đến Key user.
- **Bước 2:** Key user tiếp nhận và phản hồi thông tin trong thời gian quy định của Bảng 2, tại mục II. Chuyển yêu cầu đến Smartlog giải quyết.
- **Bước 3:** Smartlog giải quyết yêu cầu:
  - **Trường hợp 1:** Smartlog đồng ý giải quyết *(không phát sinh chi phí)* → Smartlog thực hiện giải quyết yêu cầu và làm tiếp Bước 4.
  - **Trường hợp 2:** Smartlog đồng ý giải quyết *(phát sinh chi phí)* → phản hồi đến Key user và xem xét thương thảo lại hợp đồng (nếu có).
  - **Trường hợp 3:** Smartlog không đồng ý giải quyết → phản hồi đến Key user.
- **Bước 4:** Smartlog hoàn thành trong thời gian quy định của Bảng 2, tại mục II và thông báo đến các bên liên quan.

---

## IV. KẾ HOẠCH NÂNG CẤP HỆ THỐNG

**Quy trình tiếp nhận và kế hoạch nâng cấp / bảo trì tính năng hệ thống SWM định kỳ.**

### Thời gian hoàn thiện phiên bản – 2 tuần

| Mốc thời gian | Công việc |
|---|---|
| **Tuần 1 – Thứ 2** | • Họp phân tích tính năng.<br>• Phân bổ công việc trong phiên bản 1. |
| **Tuần 1 – Chủ nhật** | • Đánh giá tiến độ thực hiện tính năng phiên bản 1.<br>• Lên kế hoạch thực hiện cho phiên bản 2. |
| **Tuần 2 – Thứ 2** | *(Chuyển sang Tuần 2)* |
| **Tuần 2 – Thứ 4** | IT hoàn thành tất cả tính năng trong phiên bản 1. |
| **Tuần 2 – Thứ 7** | QC hoàn tất chạy thử nghiệm, xác nhận cập nhật phiên bản 1. |
| **Tuần 2 – Chủ nhật** | Cập nhật phiên bản 1 lên môi trường thực. |

### Ghi chú

- **Thời gian cập nhật hệ thống:** 22:00 – 22:30 Thứ 7 hàng tuần (có thể điều chỉnh).
- **Hình thức tiếp nhận tính năng mới:** Các yêu cầu nâng cấp, bổ sung tính năng hệ thống được tiếp nhận qua email **swmsupport@gosmartlog.com**.
- **Thời gian hoàn thiện tối thiểu 14 ngày** (kể từ ngày Thứ Hai gần nhất sau khi hai bên thống nhất thực hiện yêu cầu).

---

## V. THÔNG TIN LIÊN HỆ

| Đơn vị | Tên | Chức vụ | Mức độ yêu cầu/sự cố | Liên hệ | Email |
|---|---|---|---|---|---|
| Smartlog | Lại Văn Thành | Head of Operation | Rất khẩn cấp (trường hợp không liên hệ được với các cấp hỗ trợ bên dưới) | 097 524 8750 | thanh.lai@gosmartlog.com |
| Smartlog | Ngô Thị Thúy | ASM Manager | Khẩn cấp / Rất khẩn cấp | 032 705 4145 | thuy.ngo@gosmartlog.com |
| Smartlog | Nguyễn Xuân Thủy Tiên | ASM Staff | Thông thường | 093 867 5157 | nguyen.tien@gosmartlog.com |
| Smartlog | Phan Đặng Hiếu Linh | ASM Staff | Thông thường | 82 951 9491 | linh.phan@gosmartlog.com |
| Smartlog | Lê Thị Trúc Linh | ASM Staff | Thông thường | 034 2979 449 | linh.truc@gosmartlog.com |

> **Trong đó:**
> - **ASM (Account & Service Management):** bộ phận quản lý account và dịch vụ khách hàng.
> - **Head of Operation:** Giám đốc vận hành.

---

*Xin cảm ơn! — Smartlog Supply Chain Solutions Corporation (Logistics eco-system transforming).*
