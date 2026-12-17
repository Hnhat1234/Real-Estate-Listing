# Real Estate Listing Portal with Image Labeling and Search (Group: Domain Apps)

**Đang thực hiện**

## Sản phẩm dự kiến:

- [ ] Listing posting + photos on S3;
- [ ] Rekognition labeling/moderation;
- [ ] PostGIS radius search;
- [ ] filtering by price/area;
- [ ] detail pages.

## Yêu cầu SV:

- [ ] **Specific requirements:** Services: S3, Rekognition, Lambda, RDS PostgreSQL (PostGIS), API Gateway.

### Path to a large-scale special topic:

- The 4-week course result is Phase 1 (a working version with report and evidence). The section below gives the special-topic name, Phase 2, Phase 3 and the research direction.
- Phases 2-3 are for the major design project, graduation special topic or student research; duration and group size are decided by the supervising lecturer.
- Any further development must keep the AWS Learner Lab constraints (regions, LabRole, instance limits, budget) and reuse the Phase 1 IaC/source code.
- The research part needs a research question, an experimental method, measurements on AWS and a comparison with alternative approaches.

### Path to a large-scale special topic (this topic):

**Large-scale topic: Smart real estate valuation platform.**

- [ ] **Phase 2:** valuation model (SageMaker).
- [ ] **Phase 3:** duplicate/fraudulent listing detection.
- [ ] **Research:** spatial features affecting price.

### 4-week plan (each student at least 8 hours/week):

- [ ] **Week 1:** study the services, design the architecture, draw the diagram, set up the foundation (VPC/IAM LabRole/S3...), and apply tags.
- [ ] **Week 2:** implement the core features on AWS and test each component.
- [ ] **Week 3:** integration, security, monitoring (CloudWatch), and automation/IaC where applicable.
- [ ] **Week 4:** overall testing, cost optimization, resource cleanup, and writing the report and demo.

### General requirements:

- [ ] Groups of up to 2 students; complete within 4 weeks; submit a weekly worklog recording each student's role and number of hours.
- [ ] LLM/AI (ChatGPT, Claude, Amazon Q Developer, ...) may be used for reference, code generation and debugging, but all resources must be actually deployed and run on AWS Learner Lab. State clearly which parts were AI-assisted; students must be able to explain every configuration/piece of code at the oral examination.
- [ ] Use only regions us-east-1/us-west-2; use LabRole/LabInstanceProfile (do not create IAM users/roles); EC2 nano to large only, at most 9 instances and at most 32 vCPU running simultaneously per region; EBS at most 100 GB (gp2/gp3).
- [ ] Tag resources with Project/Owner; stop/delete resources after each session; report the final cost at the end of the round.
- [ ] **Evidence:** console/CLI screenshots (showing Account ID, Region and time), source code/templates on Git, report + architecture diagram, and a demo video of at most 10 minutes.

## Lịch thời gian & hạn nộp — click vào mốc để tới phần nội dung tương ứng

**Hôm nay**

- [ ] **04-12** Bắt đầu thực hiện
- [ ] **11-12** BC tuần 1
- [ ] **18-12** BC tuần 2
- [ ] **25-12** BC tuần 3
- [ ] **01-01** BC tuần 4
- [ ] **04-01** Báo cáo phản biện
- [ ] **12-01** Báo cáo hội đồng

- Đã xong
- Đang làm
- Quá hạn
- Chưa đến hạn
- Mốc thời gian
