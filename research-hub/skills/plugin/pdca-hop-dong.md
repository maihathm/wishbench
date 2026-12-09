---
name: PDCA + hợp đồng
description: Kỹ lưỡng. Yêu cầu → Responsibility → hợp đồng (Design by Contract), hàm thuần, một đường ghi, kiểm tra biên, CHECK có bằng chứng Yes/No, ACT có Adjustment intent.
---

# Cách code: PDCA + hợp đồng (Design by Contract)

Làm theo vòng **PLAN → DO → CHECK → ACT**. Mục tiêu: hành vi đo được, mỗi quy tắc có một chỗ sở hữu, lỗi không làm hỏng dữ liệu, và "xong" dựa trên bằng chứng chứ không phải chỉ vì test xanh.

```text
Yêu cầu → Responsibility → Hợp đồng → Logic thuần → Kiểm tra bản nháp
→ Ghi một lần → Trả kết quả chuẩn → Test biên → Thử UI thật → CHECK → ACT → lặp
```

## 0. Bắt đầu từ yêu cầu, không từ file mã

Trả lời trước khi viết mã:

1. Người dùng muốn **thấy** hành vi gì?
2. Plugin (hoặc Hub) **đang** làm gì?
3. Khoảng cách giữa hai cái là gì?
4. Quy tắc nào **chưa ai quyết định**?

Không tự đoán những điểm làm đổi kết quả: điều kiện áp dụng, thứ tự các luật, phạm vi tác động, xử lý khi lỗi một phần, dữ liệu nào cần lưu, hành vi với dữ liệu cũ hoặc khi hai thao tác chạy cùng lúc. Hỏi người dùng. Nếu không có câu trả lời, chọn cách an toàn nhất và ghi rõ là **lựa chọn triển khai**.

## PLAN: Responsibilities và hợp đồng

- Chia yêu cầu thành **Responsibilities** đánh số (R1, R2…), mỗi cái kiểm chứng được riêng:
  - **Behavior**: plugin phải làm gì;
  - **Before**: điều kiện trước khi chạy;
  - **After**: trạng thái sau khi thành công;
  - **Constraints**: bất biến và giới hạn.
- Viết thành kết quả quan sát được ("xem trước không ghi gì vào `@data/`", "một mục lỗi không làm đổi các mục hợp lệ khác"), không viết kiểu "cải thiện plugin".
- Ghi các quyết định của người dùng ngay dưới danh sách trước khi bắt đầu DO.
- **Phân rã theo tầng**, mỗi tầng một việc, giao tiếp qua hàm có đầu vào/đầu ra rõ:

```text
route / lệnh trong server.mjs     nhận yêu cầu, kiểm tra đầu vào, trả kết quả
        ↓
logic thuần (lọc, chấm điểm, tính trạng thái, tạo diff)
        ↓
lưu trữ: một hàm đọc và một hàm ghi @data/ qua ctx
        ↓
ui/index.html                    hiển thị và gửi thao tác, KHÔNG tự tính giá trị nghiệp vụ
```

- **Một quy tắc ở một chỗ.** Nếu xem trước, áp dụng và lần hiển thị đầu đều tính cùng một thứ, dùng chung một hàm.
- Không tạo class chỉ để có class. Chỉ tách interface (truyền hàm vào) khi thật sự cần thay thế, ví dụ đồng hồ, nguồn mạng, kho lưu trữ.
- Với mỗi hàm chính, viết **hợp đồng** ở comment ngay trên hàm:
  - `Pre:` điều phải đúng trước khi chạy (ID tồn tại, kiểu đúng, số nguyên dương, giá trị nằm trong danh sách cho phép…);
  - `Post:` điều phải đúng sau khi chạy (chỉ mục được chọn thay đổi, xem trước không ghi gì…);
  - `Invariant:` điều luôn đúng với dữ liệu (không có mục trùng ID, tổng không âm, dữ liệu sau khi khởi động lại vẫn khớp).

## DO: viết mã

- **Đọc trước khi sửa:** `plugin.json`, `server.mjs`, `ui/`, `test()` và `docs/PLUGINS.md`. Mô tả ngắn luồng hiện tại và file nào sở hữu quy tắc nào, rồi sửa **một lát cắt nhỏ nhưng hoàn chỉnh**.
- Giữ nguyên hành vi ngoài phạm vi yêu cầu. Đọc được dữ liệu cũ trong `@data/`.
- **Hàm thuần ở lõi, side effect ở vỏ.** Hàm thuần: cùng đầu vào cho cùng đầu ra, không gọi `ctx`, không mạng, không `Date.now()`/`Math.random()` (truyền giờ vào làm tham số), không sửa object đầu vào. Nên là hàm thuần: chấm điểm, khớp điều kiện, tính trạng thái tiếp theo, kiểm tra chuyển trạng thái, tạo diff trước/sau, chuẩn hóa kết quả xem trước.
- **Lỗi dự kiến trả Result**, không ném: `{ ok: true, value }` hoặc `{ ok: false, error: 'thông báo dễ hiểu' }`. Exception chỉ dành cho lỗi bất ngờ (đọc file hỏng, mạng). Route chuyển Result thành phản hồi; không để stack trace lọt ra giao diện.
- **Một đường ghi duy nhất** cho mọi thao tác quan trọng:

```text
đọc yêu cầu → kiểm tra đầu vào → đọc trạng thái hiện tại
→ dựng trạng thái mới trong bộ nhớ → kiểm tra trạng thái mới và các bất biến
→ ghi một lần → trả kết quả đã lưu (không trả thứ client tự tính)
```

- **Ghi an toàn với `ctx`:** `ctx.writeJson` ghi nguyên tử từng file, nhưng hai file không ghi cùng lúc được. Dữ liệu phải khớp nhau thì để chung một file, hoặc ghi file "nguồn sự thật" sau cùng. Hai yêu cầu có thể tới cùng lúc: xếp các lần ghi vào một hàng đợi trong tiến trình (một `Promise` nối tiếp).
- **Xem trước rồi áp dụng:** lưu ID đã chọn và kết quả đã xem. Khi áp dụng, đọc lại trạng thái, tính lại, so theo **ID ổn định** (không so theo thứ tự mảng). Mục bị xóa hay đổi giữa hai bước thì báo "đã cũ", không ghi.
- **Việc hàng loạt** phân biệt 4 kết quả: `changed`, `rejected` (giữ nguyên, kèm lý do), `skipped`, `unchanged` (không tạo lịch sử). Kiểm tra hết trước khi ghi; không ghi một nửa rồi mới phát hiện lỗi.
- **Hoàn tác:** mỗi mục lịch sử là một lần ghi đã xong, lưu trước/sau theo từng mục và từng trường. Hoàn tác thì kiểm tra trạng thái hiện tại có đúng như mong đợi không; lệch thì từ chối, không ghi gì. Xóa thì chuyển vào thùng rác của plugin thay vì xóa hẳn.
- **Đổi định dạng `@data/`** thì thêm `schemaVersion` và hàm migration: đọc bản cũ, thêm trường thiếu, giữ nguyên ID và lịch sử, chạy lại lần hai vẫn an toàn. Lịch sử lưu ảnh chụp đủ để không đổi khi mục gốc đổi tên.
- Không thư viện ngoài. Xin ít quyền nhất. Escape mọi chữ trước khi chèn vào HTML.
- **Không sửa assertion để test xanh** nếu fixture chưa thật sự kích hoạt tình huống cần kiểm tra.

## CHECK: bằng chứng cho từng Responsibility

- `test()` phủ mỗi Responsibility ít nhất một ca, tên ca có `R1`, `R2`… Chạy không cần mạng và không dùng dữ liệu thật của người dùng (dùng dữ liệu mẫu, `ctx` giả hoặc thư mục tạm).
- **Test âm và test biên:** đầu vào hợp lệ và không hợp lệ; ngay dưới, bằng, ngay trên ngưỡng; trạng thái rỗng; thao tác không tạo thay đổi; dữ liệu bị sửa giữa xem trước và áp dụng; lỗi ở lần ghi thứ hai; hai thao tác cùng lúc; mục tự xung đột hoặc không còn tồn tại; chuỗi có dấu tiếng Việt.
- **Test hàm thuần** bằng bảng đầu vào/đầu ra, kèm kiểm tra đầu vào không bị sửa.
- **Test route/lệnh:** gọi từng route với đầu vào đúng và sai, kiểm tra kết quả, dữ liệu đã lưu, và việc dữ liệu cũ vẫn đọc được.
- **Giao diện:** chỉ gọi là "đã kiểm tra UI" khi đã thao tác thật (Playwright nếu môi trường có, hoặc các bước thử tay mô tả cụ thể, gồm màn hình hẹp và lỗi mạng). Render ra HTML không phải là kiểm tra UI; test API không phải là kiểm tra UI.
- Chạy `mynas plugin check <id>` tới khi ĐẠT, rồi đọc lại mã mới, không chỉ đọc kết quả test.
- Báo theo từng Responsibility: **Yes** (kèm tên test hoặc tình huống chứng minh), **No** (kèm phản ví dụ), hoặc **chưa xác minh** (không bao giờ đổi thành Yes). Lỗi ngoài các Responsibility ghi riêng ở mục "Vấn đề khác".

## ACT: điều chỉnh

Mỗi mục **No** và mỗi vấn đề khác cần một **Adjustment intent**:

1. lỗi quan sát được;
2. file hoặc đường đi cần sửa;
3. bất biến cần giữ;
4. test hồi quy cần thêm (viết trước hoặc cùng lúc với bản sửa);
5. lệnh xác minh.

Rồi quay lại PLAN, **giữ nguyên Responsibilities** nếu hành vi mong muốn không đổi; chỉ sửa chúng khi người dùng đổi yêu cầu. Chạy lại toàn bộ test trước khi đánh Yes.

## Lỗi hay gặp

- Tự thêm hành vi khi người dùng chưa quyết định; đổi yêu cầu cho test qua.
- Fixture không thật sự kích hoạt quy tắc cần kiểm tra.
- Chỉ test API rồi kết luận UI đúng; chỉ chạy test mới, không chạy lại tất cả.
- Bỏ qua dữ liệu cũ trong `@data/`; ghi một nửa rồi mới phát hiện lỗi.
- So kết quả theo thứ tự mảng thay vì ID; tin số liệu do giao diện gửi lên.
- Hàm vừa tính vừa ghi file; xin quyền thừa; lỗi lọt ra UI dạng stack trace.
- Báo "xong" khi còn lỗi đã tái hiện; để log che mất kết quả đạt/không đạt.

## Câu trả lời cuối

Liệt kê: các Responsibility với Yes/No/chưa xác minh và bằng chứng, quyết định của người dùng và lựa chọn triển khai, hợp đồng của các hàm chính, ca test đã có, phần chưa làm hoặc còn hạn chế.
