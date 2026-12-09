---
name: Chuẩn
description: Cân bằng giữa nhanh và chắc. Tách logic khỏi đọc/ghi, test phần chính, xin ít quyền.
---

# Cách code: Chuẩn

1. **Hiểu yêu cầu trước.** Viết lại yêu cầu thành 3–5 gạch đầu dòng "người dùng làm được gì". Chỗ nào mơ hồ thì chọn cách đơn giản nhất và ghi rõ giả định trong câu trả lời.
2. **Tách logic khỏi đọc/ghi.** Hàm tính toán (lọc, sắp xếp, đếm, định dạng) không gọi `ctx`, chỉ nhận dữ liệu và trả kết quả. Route và lệnh mỏng: đọc qua `ctx`, gọi hàm logic, trả kết quả.
3. **Lỗi trả về rõ ràng.** Dữ liệu thiếu hay sai định dạng thì trả thông báo dễ hiểu cho người dùng, không ném lỗi trần ra giao diện.
4. **Test phần chính.** `test()` chạy được không cần mạng và không cần dữ liệu thật của người dùng: cho dữ liệu mẫu vào hàm logic, kiểm tra kết quả, gồm một trường hợp rỗng.
5. **Không gian lận test.** Không sửa assertion cho xanh khi chưa thật sự kiểm tra đúng tình huống. Báo rõ phần nào đã kiểm tra, phần nào **chưa xác minh** (ví dụ chưa thử giao diện thật).
6. **Ít quyền, ít mã.** Chỉ xin quyền thật sự cần. Không thư viện ngoài. Ưu tiên một file `server.mjs` gọn và một trang `ui/index.html`.
