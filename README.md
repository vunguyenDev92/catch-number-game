# catch-number-game

**Trán Đấu 3D** là game đấu đội trên điện thoại. Di chuyển bằng joystick, tìm đối thủ và nhập số trên trán họ để ghi điểm. Có chế độ chơi với máy và phòng chơi trực tuyến bằng mã 6 ký tự.

Mỗi người xuất phát tại một điểm riêng ở khu vực của phe mình. Game dùng góc nhìn thứ nhất: kéo trên màn hình để quay đầu, dùng joystick để di chuyển theo hướng nhìn. Số chỉ nằm trên trán và chỉ đọc được khi nhìn mặt trước của nhân vật; bảng mục tiêu không tiết lộ số. Khi hồi sinh, máy chủ chọn một điểm xuất phát xa những người chơi còn sống.
Nhân vật khác chỉ hiện trong tầm quan sát 18 m; ống nhòm mở rộng tầm này lên 30 m. Bản đồ nhỏ cũng chỉ đánh dấu người chơi trong tầm quan sát.

Bản đồ voxel có lâu đài, cối xay gió, sông và nhà có thể đi vào. Thanh công cụ gồm máy ảnh chụp khuôn mặt nhân vật khi nhìn trực diện (xem/lưu trong album), ống nhòm phóng xa và nút ẩn nấp chỉ hoạt động khi ở trong nhà. Khi ẩn nấp, đối thủ không thấy bạn trên bản đồ nhỏ và không thể hạ bạn bằng cách nhập số. Ảnh chụp được giữ trong phiên trình duyệt hiện tại.

Bản đồ hiện rộng 96 × 96 đơn vị, có 8 ngôi nhà, 4 tháp canh, 4 khu đổ nát, 4 quầy chợ, cổng đá, đá lớn, nhiều cây và 3 cây cầu qua sông. Một trận kéo dài 5 phút hoặc đến khi một phe đạt 20 điểm để đủ thời gian khám phá và tìm đối thủ.

## Triển khai trên Vercel

`vercel.json` phục vụ giao diện từ thư mục `web/`. Vercel Function trong `api/[...path].js` chuyển tiếp các yêu cầu phòng chơi đến máy chủ hiện tại trên Sites, nên chế độ trực tuyến cần máy chủ đó tiếp tục hoạt động.
