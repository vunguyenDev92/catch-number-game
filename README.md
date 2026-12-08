# catch-number-game

**Trán Đấu 3D** là game đấu đội trên điện thoại. Di chuyển bằng joystick, tìm đối thủ và nhập số trên trán họ để ghi điểm. Một khi đã nhớ số, bạn có thể nhập để hạ đối thủ ở bất kỳ vị trí nào, kể cả khi họ đã ra khỏi tầm nhìn; người đang ẩn nấp vẫn được bảo vệ. Có chế độ chơi với máy và phòng chơi trực tuyến bằng mã 6 ký tự. Phòng trực tuyến có lobby cho 2–12 người: mọi người bấm **Sẵn sàng**, sau đó chủ phòng bấm **Bắt đầu trận**. Đồng hồ 5 phút bắt đầu khi trận được mở.

Mỗi người xuất phát tại một điểm riêng ở khu vực của phe mình. Game dùng góc nhìn thứ nhất: kéo trên màn hình để quay đầu, dùng joystick để di chuyển theo hướng nhìn. Camera và hai tay chuyển động khi chạy, tăng tốc và nhảy. Số chỉ nằm trên trán và chỉ đọc được khi nhìn mặt trước của nhân vật; bảng mục tiêu không tiết lộ số. Khi hồi sinh, máy chủ chọn một điểm xuất phát xa những người chơi còn sống.
Nhân vật khác chỉ hiện trong tầm quan sát 18 m; ống nhòm mở rộng tầm này lên 45 m trong 8 giây. Bản đồ nhỏ thường chỉ đánh dấu người chơi trong tầm quan sát.

Bản đồ voxel có sáu vùng đồi bậc cao tới khoảng 4 m, lối đi bằng phẳng quanh nhà, cầu và điểm xuất phát, cùng lâu đài, cối xay gió, sông và nhà có thể đi vào. Ống nhòm, giày tăng tốc và radar rơi xuống các vị trí trên bản đồ; đi tới gần để nhặt. Nhấn **Đồ dùng** để mở thanh công cụ; thanh này tự ẩn khi mở bàn phím số. Mỗi lần nhặt cho một lượt dùng: kích hoạt xong vật phẩm biến mất khỏi túi, hiệu lực kéo dài 8 giây. Giày giúp chạy nhanh hơn, radar đánh dấu đối thủ không ẩn nấp trên bản đồ nhỏ. Trong phòng trực tuyến, mỗi vật phẩm chỉ có một người nhặt được tại một thời điểm và xuất hiện lại sau 30 giây. Nút ẩn nấp chỉ hoạt động khi ở trong nhà; đối thủ không thấy người đang ẩn nấp trên bản đồ nhỏ và không thể hạ họ bằng cách nhập số.

Bản đồ hiện rộng 96 × 96 đơn vị, có 8 ngôi nhà, 4 tháp canh, 4 khu đổ nát, 4 quầy chợ, cổng đá, đá lớn, nhiều cây và 3 cây cầu qua sông. Một trận kéo dài 5 phút hoặc đến khi một phe đạt 20 điểm để đủ thời gian khám phá và tìm đối thủ.

## Triển khai trên Vercel

`vercel.json` phục vụ giao diện từ thư mục `web/`. Trên tên miền Vercel chính, trình duyệt gửi API trò chơi trực tiếp đến máy chủ Sites để giảm độ trễ di chuyển; Vercel Function trong `api/[...path].js` vẫn chuyển tiếp API cho các bản xem trước. Chế độ trực tuyến cần máy chủ Sites tiếp tục hoạt động.
