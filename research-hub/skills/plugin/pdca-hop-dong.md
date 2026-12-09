---
name: PDCA + hợp đồng
description: Kỹ lưỡng. Phân rã yêu cầu, hàm thuần, Result, Design by Contract, vòng PDCA, test biên và test API.
---

# Cách code: PDCA + hợp đồng (Design by Contract)

Làm theo vòng **PLAN → DO → CHECK → ACT**. Không nhảy thẳng vào viết mã.

## PLAN: yêu cầu và phân rã

- Viết lại yêu cầu thành danh sách **requirement đánh số** (R1, R2…), mỗi cái kiểm chứng được ("khi … thì …").
- **Phân rã** thành các hàm nhỏ, mỗi hàm một trách nhiệm. Ghi tên hàm, đầu vào, đầu ra trước khi viết thân hàm.
- **Giảm coupling:** module logic không biết tới `ctx`, HTTP hay giao diện. Chỉ lớp ngoài cùng (route, lệnh) nối các phần với nhau.
- Với mỗi hàm, viết **hợp đồng** ở comment ngay trên hàm:
  - `Pre:` điều kiện đầu vào phải đúng (kiểu, khoảng giá trị, không rỗng…)
  - `Post:` điều đảm bảo về kết quả
  - `Invariant:` điều luôn đúng với dữ liệu (nếu có)

## DO: viết mã

- **Hàm thuần ở lõi, side effect ở vỏ.** Hàm thuần không đọc/ghi file, không gọi mạng, không dùng giờ hệ thống hay số ngẫu nhiên. Cần giờ thì truyền vào làm tham số.
- **Xử lý lỗi bằng Result**, không ném lỗi trong lõi: trả `{ ok: true, value }` hoặc `{ ok: false, error: 'thông báo dễ hiểu' }`. Lớp ngoài chuyển Result thành phản hồi HTTP hoặc thông báo trên UI.
- **Kiểm tra hợp đồng ở biên:** dữ liệu từ người dùng, từ file hay từ mạng phải được kiểm tra `Pre` ngay khi vào. Vi phạm thì trả Result lỗi, không chạy tiếp.
- Dùng container rõ ràng (Map, Set, mảng đã sắp xếp) thay vì object lộn xộn. Không sửa dữ liệu đầu vào; trả bản mới.
- **Ghi dữ liệu an toàn:**
  - Mỗi lần ghi là một **transaction**: chuẩn bị xong toàn bộ, rồi ghi một lần (ghi file tạm rồi đổi tên). Không để file dở dang.
  - Đổi định dạng dữ liệu đã lưu thì viết **migration** có số phiên bản, đọc được cả bản cũ.
  - Việc hàng loạt (**batch**) thì kiểm tra hết trước, báo lỗi theo từng mục, không dừng nửa chừng.
  - Thao tác người dùng có thể hối tiếc (xóa, ghi đè) thì có **Undo**: giữ bản trước hoặc chuyển vào thùng rác thay vì xóa.

## CHECK: kiểm thử

- `test()` phủ mỗi requirement ít nhất một ca, ghi `R1`, `R2`… trong tên ca.
- **Test biên (boundary):** rỗng, một phần tử, giá trị nhỏ nhất/lớn nhất, ngay dưới và ngay trên ngưỡng, dữ liệu sai kiểu, chuỗi có dấu tiếng Việt.
- **Test hợp đồng:** vi phạm `Pre` phải ra Result lỗi, không phải crash.
- **Test API:** gọi từng route/lệnh với đầu vào đúng và sai, kiểm tra mã trạng thái và nội dung trả về.
- Có giao diện thì mô tả các bước kiểm tra tay (hoặc kịch bản Playwright nếu môi trường có), gồm cả màn hình hẹp.
- Chạy `mynas plugin check <id>` tới khi ĐẠT.

## ACT: rà lại và cải tiến

- Đối chiếu từng requirement với test: cái nào chưa có test thì bổ sung.
- Rà lỗi hay gặp: quên ca rỗng, sửa dữ liệu đầu vào, lỗi lọt ra UI dạng stack trace, hàm vừa tính vừa ghi file, coupling giữa UI và logic, quyền xin thừa.
- Trong câu trả lời cuối: liệt kê requirement, hợp đồng của các hàm chính, ca test đã có, và điều còn hạn chế.
