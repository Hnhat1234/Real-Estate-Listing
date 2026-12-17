# Báo cáo tuần 1

**Đề tài** Real Estate Listing Portal with Image Labeling and Search (nhóm Domain Apps)

[Mã nguồn GitHub công khai](https://github.com/Hnhat1234/Real-Estate-Listing)

## Bài toán

Khi tìm nhà gần trường hoặc chỗ làm, người dùng muốn lọc theo khoảng cách, giá và diện tích. Nếu chỉ tìm theo quận, họ có thể bỏ sót căn nhà ở gần nhưng nằm bên kia ranh giới. Người đăng cần đưa ảnh lên cùng tin. Khi số tin tăng, hệ thống cần hỗ trợ gắn nhãn và sàng lọc ảnh tự động.

## Yêu cầu của đề tài

- Cho phép đăng tin có vị trí, giá, diện tích và ảnh. Ảnh được lưu trên Amazon S3 và được AWS Lambda gửi cho Amazon Rekognition để gắn nhãn, kiểm duyệt.
- Cho phép chọn một điểm và tìm tin theo bán kính bằng PostgreSQL/PostGIS trên Amazon RDS. Người dùng có thể lọc theo giá, diện tích và mở trang chi tiết. Giao diện gọi API qua Amazon API Gateway.
- Trong bốn tuần, triển khai bản chạy được trên AWS Learner Lab và nộp mã nguồn, báo cáo, sơ đồ, ảnh minh chứng và video demo tối đa 10 phút.

## Sơ đồ kiến trúc

[![Sơ đồ kiến trúc dự kiến](https://raw.githubusercontent.com/Hnhat1234/Real-Estate-Listing/b6f65142baa54efba8e21f8cef64e04cb10a9786/weekly-report/week-01/Kien-truc-Real-Estate-Listing.png)](https://github.com/Hnhat1234/Real-Estate-Listing/blob/b6f65142baa54efba8e21f8cef64e04cb10a9786/weekly-report/week-01/Kien-truc-Real-Estate-Listing.png)

[File Draw.io](https://github.com/Hnhat1234/Real-Estate-Listing/blob/b6f65142baa54efba8e21f8cef64e04cb10a9786/weekly-report/week-01/Kien-truc-Real-Estate-Listing.drawio)

## Công việc và số giờ

| Thành viên | MSSV | Vai trò và công việc | Số giờ thực tế | Minh chứng |
| --- | --- | --- | --- | --- |
| Lê Quang Minh | 24162072 | Tìm hiểu triển khai AWS và cấu hình GitHub Actions để build, test và deploy từ nhánh `dev`. | 14 giờ | [Commit](https://github.com/Hnhat1234/Real-Estate-Listing/commit/47b26c7d74842e57f6c8338fa955921c44856aea) |
| Nghiêm Quang Huy | 23110222 | Thiết kế kiến trúc AWS và lập checklist công việc theo tuần. | 8 giờ | [Commit](https://github.com/Hnhat1234/Real-Estate-Listing/commit/b6f65142baa54efba8e21f8cef64e04cb10a9786) |

Commit của Huy là bản cập nhật sau kỳ báo cáo.

## Kết quả trong tuần

- Nhóm đã [thiết kế cách hệ thống đăng tin, tải ảnh và tìm bất động sản](https://github.com/Hnhat1234/Real-Estate-Listing/blob/c3c4e578fa40a87dfd749e640de783f1f753b113/docs/AWS.md), đồng thời [mô tả dữ liệu giao diện gửi và nhận qua API](https://github.com/Hnhat1234/Real-Estate-Listing/blob/68005ac3132188c8f559195b9ea2c8aec204d182/docs/API.md).
- Trên máy local, nhóm đã [dựng khung website, API và cấu trúc cơ sở dữ liệu](https://github.com/Hnhat1234/Real-Estate-Listing/commit/d2decde5738cecf6c7a54873528f87176b434e2e). Nhóm cũng [kiểm tra Lambda phản hồi thành công khi gọi `/health`](https://github.com/Hnhat1234/Real-Estate-Listing/blob/c8011bd59d989efbdf1bbec5393cbb5488fedc69/backend/test/health.test.js).
- Nhóm đã thử [đưa API lên Lambda và API Gateway](https://github.com/Hnhat1234/Real-Estate-Listing/actions/runs/48720366042) và [tải website tĩnh lên S3](https://github.com/Hnhat1234/Real-Estate-Listing/actions/runs/48720366102) ở `ap-southeast-2` để kiểm tra quy trình triển khai.

Nhóm chưa có minh chứng về VPC, S3, `LabRole` và tag `Project`/`Owner` trên Learner Lab. Các chức năng đăng tin, xử lý ảnh và tìm kiếm đang ở bước thiết kế.

## Kế hoạch tuần 2

- Dựng phần nền trên Learner Lab ở `us-east-1`, gắn tag và lưu ảnh minh chứng `/health` qua API Gateway.
- Thử đăng một tin vào RDS/PostGIS và tải một ảnh lên S3 để Rekognition gắn nhãn, kiểm duyệt. Thử tìm lại tin theo bán kính, giá, diện tích và mở trang chi tiết.

## Khai báo sử dụng AI

Nhóm dùng ChatGPT để tìm thông tin, phát triển ý tưởng, đề xuất kế hoạch và phác thảo kiến trúc. Nhóm đọc lại và duyệt kế hoạch trước khi thực hiện. Với mã nguồn, ChatGPT đề xuất cấu trúc thư mục và viết bản nháp khung code. Nhóm đọc, tìm hiểu và duyệt bản nháp trước khi cho ChatGPT đưa mã vào dự án. ChatGPT cũng hỗ trợ vẽ sơ đồ và biên tập báo cáo.
