# Báo cáo tuần 2

**Đề tài** Real Estate Listing Portal with Image Labeling and Search (nhóm Domain Apps)

[Mã nguồn GitHub công khai](https://github.com/Hnhat1234/Real-Estate-Listing)

## Bài toán

Khi tìm nhà gần trường hoặc chỗ làm, người dùng muốn lọc theo khoảng cách, giá và diện tích. Nếu chỉ tìm theo quận, họ có thể bỏ sót căn nhà ở gần nhưng nằm bên kia ranh giới. Người đăng cần đưa ảnh lên cùng tin. Khi số tin tăng, hệ thống cần hỗ trợ gắn nhãn và sàng lọc ảnh tự động.

## Yêu cầu của đề tài

- Cho phép đăng tin có vị trí, giá, diện tích và ảnh. Ảnh được lưu trên Amazon S3 và được AWS Lambda gửi cho Amazon Rekognition để gắn nhãn, kiểm duyệt.
- Cho phép chọn một điểm và tìm tin theo bán kính bằng PostgreSQL/PostGIS trên Amazon RDS. Người dùng có thể lọc theo giá, diện tích và mở trang chi tiết. Giao diện gọi API qua Amazon API Gateway.
- Trong bốn tuần, triển khai bản chạy được trên AWS Learner Lab và nộp mã nguồn, báo cáo, sơ đồ, ảnh minh chứng và video demo tối đa 10 phút.

## Sơ đồ kiến trúc

[![Sơ đồ kiến trúc dự kiến](https://raw.githubusercontent.com/Hnhat1234/Real-Estate-Listing/dev/docs/diagram.png)](https://github.com/Hnhat1234/Real-Estate-Listing/blob/dev/docs/diagram.png)

[File Draw.io](https://github.com/Hnhat1234/Real-Estate-Listing/blob/dev/docs/diagram.drawio)

Sơ đồ thể hiện các luồng chính, dùng kết nối trực tiếp tới RDS. Phần xử lý ảnh đang được chuẩn bị để triển khai trên AWS.

## Công việc và số giờ

| Thành viên | MSSV | Vai trò và công việc | Số giờ thực tế | Minh chứng |
| --- | --- | --- | --- | --- |
| Lê Quang Minh | 24162072 | Viết các API tạo, sửa, xóa và tìm tin; bổ sung phần đăng ký, đăng nhập và cập nhật cơ sở dữ liệu. | 10 giờ | [Commit](https://github.com/Hnhat1234/Real-Estate-Listing/commit/cd9b15c5a568c4cc05b3a25b2b0505cd29449a2f) |
| Nghiêm Quang Huy | 23110222 | Bổ sung API quản trị, kiểm duyệt ảnh và gợi ý địa điểm; sửa lỗi backend, chuẩn bị cấu hình Docker và AWS. | 7 giờ | [Commit](https://github.com/Hnhat1234/Real-Estate-Listing/commit/c4f2b759866954adafca397e5be9ddfb1846433c) · [Cấu hình](https://github.com/Hnhat1234/Real-Estate-Listing/commit/e59b16291ac9089234464be1888fccb8068d389b) |

Các commit minh chứng cho phần chức năng và cấu hình được cập nhật sau kỳ báo cáo. Số giờ của Huy còn thiếu 1 giờ so với yêu cầu tối thiểu 8 giờ/người/tuần.

## Kết quả trong tuần

- Nhóm đã [viết phần đăng ký, đăng nhập và kết nối cơ sở dữ liệu](https://github.com/Hnhat1234/Real-Estate-Listing/commit/a94c7163b3d34f38939dc19ad6c284cd4f5416cf). Phần [tạo, sửa, xóa và tìm tin](https://github.com/Hnhat1234/Real-Estate-Listing/commit/cd9b15c5a568c4cc05b3a25b2b0505cd29449a2f) đã có xử lý tìm theo bán kính, lọc giá, diện tích và xem chi tiết.
- Đã [bổ sung các API theo từng vai trò](https://github.com/Hnhat1234/Real-Estate-Listing/commit/c4f2b759866954adafca397e5be9ddfb1846433c). Quản trị viên có thể đổi quyền tài khoản, ẩn hoặc khôi phục tin và duyệt lại ảnh. Người dùng có thể lấy gợi ý địa điểm kèm tọa độ; phần này còn cần nạp dữ liệu địa điểm.
- Đã [viết phần gọi Rekognition để gắn nhãn và kiểm duyệt ảnh](https://github.com/Hnhat1234/Real-Estate-Listing/commit/cd9b15c5a568c4cc05b3a25b2b0505cd29449a2f), đồng thời [sửa lỗi phân trang bị thiếu tin, kiểm tra giá và xử lý yêu cầu quá lớn](https://github.com/Hnhat1234/Real-Estate-Listing/commit/c4f2b759866954adafca397e5be9ddfb1846433c). Code backend được tách theo chức năng để nhóm dễ đọc và sửa tiếp.
- Nhóm đã [chỉnh Docker để chạy backend cùng PostgreSQL/PostGIS và chuẩn bị cấu hình triển khai luồng ảnh trên AWS](https://github.com/Hnhat1234/Real-Estate-Listing/commit/e59b16291ac9089234464be1888fccb8068d389b). Cấu hình có bucket S3 riêng tư, Lambda xử lý ảnh, quyền gọi từ S3 và nơi lưu sự kiện xử lý thất bại.

Cấu hình xử lý ảnh hiện mới được chuẩn bị ở local. Nhóm chưa có minh chứng chạy trọn luồng S3, Lambda, Rekognition và RDS trên Learner Lab như kế hoạch tuần trước. Giao diện đăng tin và tìm kiếm cũng còn cần nối với API.

## Kế hoạch tuần 3

- Hoàn tất phần nền trên Learner Lab ở `us-east-1`, dùng `LabRole`, gắn tag `Project`/`Owner` và kiểm tra kết nối tới RDS riêng tư.
- Triển khai luồng ảnh, thử tải một ảnh lên S3 để Lambda gọi Rekognition rồi lưu nhãn và trạng thái vào RDS. Kiểm tra cả trường hợp ảnh bị từ chối và yêu cầu xử lý lại.
- Nối giao diện với API để thử đăng tin, tìm theo bán kính, lọc giá, diện tích và mở chi tiết. Lưu log CloudWatch và ảnh minh chứng cho các bước đã chạy được.

## Khai báo sử dụng AI

Nhóm dùng ChatGPT để tìm thông tin, đề xuất kế hoạch và rà lại kiến trúc. Với mã nguồn, ChatGPT hỗ trợ viết API, sửa lỗi và chuẩn bị cấu hình triển khai. Nhóm đọc, tìm hiểu và duyệt bản nháp trước khi đưa mã vào dự án. ChatGPT cũng hỗ trợ biên tập báo cáo.
