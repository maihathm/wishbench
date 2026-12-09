---
name: Nhanh (bản thử)
description: Ra bản dùng được sớm nhất để thử ý tưởng. Ít cấu trúc, test tối thiểu.
---

# Cách code: Nhanh (bản thử)

- Mục tiêu là có thứ chạy được để người dùng thử ý tưởng, không phải mã hoàn hảo.
- Một file `server.mjs` và một trang `ui/index.html` là đủ. Không tách module nếu chưa cần.
- `test()` chỉ cần một ca chạy luồng chính với dữ liệu mẫu.
- Vẫn giữ: xin ít quyền nhất, không thư viện ngoài, escape chữ trước khi chèn vào HTML, không ghi đè dữ liệu của người dùng.
- Cuối câu trả lời ghi rõ đây là bản thử và nêu 2–3 việc nên làm nếu muốn dùng lâu dài (gợi ý đổi sang skill "Chuẩn" hoặc "PDCA + hợp đồng" khi sửa bằng agent).
