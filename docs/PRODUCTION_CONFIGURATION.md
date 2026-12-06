# Triển khai production trên Vercel và Render

Vercel chạy Next.js. Render build và chạy Spring Boot từ Dockerfile Maven trên GitHub. Backend tiếp tục dùng Supabase PostgreSQL và Storage hiện tại. Chỉ bắt đầu triển khai và chọn gói compute sau khi được phê duyệt.

## Render

Với đợt thử nghiệm, tạo Web Service riêng trên gói **Free** và chỉ liên kết nhánh triển khai. Không tạo database, disk hay dịch vụ bổ sung trên Render. Chỉ cài biến và Secret Files trong Dashboard. Giữ trống cấu hình SMTP và đặt các biến Calendar, nhắc học, liên hệ thành `false` trước khi chạy lần đầu.

1. Sau khi các thay đổi được duyệt và có trên nhánh phát hành GitHub, chọn **Web Service**, kết nối repository và chọn nhánh đã duyệt. Giữ **Auto-Deploy Off** cho lần triển khai đầu.
2. Chọn runtime **Docker**, Root Directory `backend`, Dockerfile Path `./Dockerfile` và Docker Build Context `.`. Giữ Docker Command mặc định. Dockerfile build bằng Maven Wrapper trên Java 17, rồi chạy JAR bằng JRE 17 với UID 10001 và GID 1000. Render tự build image từ GitHub.
3. Đặt Health Check Path `/api/v1/public/categories`. Endpoint này kiểm tra Spring Boot và đọc PostgreSQL. Lệnh mặc định bind `0.0.0.0` vào `PORT` do Render cấp, mặc định 10000.
4. Thêm biến runtime và Secret Files theo các bảng bên dưới trước khi bắt đầu deployment. Render kết thúc TLS ở load balancer rồi chuyển HTTP nội bộ. Giữ `SERVER_FORWARD_HEADERS_STRATEGY=native` và xác minh `request.isSecure()` qua endpoint CSRF trên HTTPS. Giữ `APP_SECURITY_BROWSER_LOCALHTTP=false`.

Render Singapore là điểm khởi đầu để đo độ trễ từ Việt Nam. PostgreSQL và Storage tiếp tục ở Supabase Sydney. Đo độ trễ của xác thực, checkout và tải tài liệu vì các yêu cầu này có thể đi qua cả hai khu vực.

[Docker trên Render](https://render.com/docs/docker) · [Render monorepo](https://render.com/docs/monorepo-support) · [Port và TLS](https://render.com/docs/web-services) · [Runtime Secret Files](https://render.com/docs/docker-secrets#accessing-secret-files-at-runtime) · [Render regions](https://render.com/docs/regions).

### RAM và lựa chọn gói

| Gói Web Service | Tài nguyên | Phạm vi phù hợp |
| --- | --- | --- |
| Free | 0,1 CPU và 512 MB RAM | Thử giao diện, auth và API ít tải. Dịch vụ có thể ngủ sau 15 phút không có lưu lượng vào, khởi động nguội chậm và chặn SMTP outbound trên cổng 25, 465, 587. |
| Starter | 0,5 CPU và 512 MB RAM | Dịch vụ chạy thường trực với tải nhẹ. Phù hợp hơn khi cần worker nội bộ hoặc SMTP cổng 587. Vẫn cần đo headroom vì dung lượng RAM bằng Free. |

Image định mức heap 48–192 MiB, metaspace tối đa 128 MiB, code cache 48 MiB và direct memory 32 MiB. Những mức đó không bao gồm toàn bộ bộ nhớ native, stack và page cache. Hikari mặc định tối đa 4 kết nối, min idle 0. Sau lần triển khai được phê duyệt, kiểm tra RAM lúc khởi động, lúc đăng nhập đồng thời và lúc xử lý ảnh/PDF thật. Render chặn SMTP cổng 25 trên mọi gói. [Render compute plans](https://render.com/docs/compute-plans) · [Render Free](https://render.com/docs/free).

### Biến và tệp backend

| Nhóm | Biến | Cấu hình |
| --- | --- | --- |
| Cổng | `PORT` | Render cấp. Mặc định `10000`. |
| HTTPS | `SERVER_FORWARD_HEADERS_STRATEGY`, `APP_SECURITY_BROWSER_LOCALHTTP` | `native` và `false`. |
| Origin | `APP_SECURITY_BROWSER_ALLOWEDORIGINS` | Origin Vercel chính xác, ví dụ `https://learn.example.org`. Nếu có nhiều origin, đặt domain chính ở đầu. Không dùng wildcard. |
| JWT | `APP_SECURITY_JWT_PRIVATEKEY`, `APP_SECURITY_JWT_PUBLICKEY` | `file:/etc/secrets/jwt-private.pem` và `file:/etc/secrets/jwt-public.pem`. Cặp RSA tối thiểu 2048 bit, private PKCS#8 và public X.509. |
| JWT | `APP_SECURITY_JWT_ISSUER`, `APP_SECURITY_JWT_AUDIENCE` | Định danh production đồng nhất giữa phát và xác thực JWT. |
| Khôi phục mật khẩu | `APP_SECURITY_PASSWORDRESET_HMACSECRET` | Secret Base64 giải mã ra từ 32 byte trở lên. Bắt buộc khi khởi động. |
| PostgreSQL | `DATABASE_URL` | `jdbc:postgresql://<SESSION_POOLER_HOST>:5432/postgres?sslmode=verify-full&sslrootcert=/etc/secrets/supabase-ca.pem`. Lấy host từ Supabase Sydney hiện tại. Dùng đúng CA và tách mật khẩu khỏi URL. |
| PostgreSQL | `DATABASE_USERNAME`, `DATABASE_PASSWORD` | Tài khoản ứng dụng được phép dùng Session Pooler của dự án hiện tại và mật khẩu riêng. |
| Schema | `SPRING_FLYWAY_ENABLED`, `SPRING_JPA_HIBERNATE_DDLAUTO`, `SPRING_SQL_INIT_MODE` | Dockerfile mặc định `false`, `none`, `never`. Giữ V17 hiện tại. Để trống Pre-Deploy Command. |
| Supabase Storage | `APP_BANKQR_STORAGEORIGIN`, `APP_BANKQR_BUCKET`, `APP_BANKQR_SERVICEKEY` | Origin HTTPS của Supabase hiện tại, bucket private `teacher-bank-qr` và secret key chỉ ở Render. Ảnh bìa dùng bucket `course-covers` với cùng origin/key. |
| Supabase Storage | `APP_ASSIGNMENTDOCUMENTS_STORAGEORIGIN`, `APP_ASSIGNMENTDOCUMENTS_SERVICEKEY` | Tùy chọn. Để hai biến **chưa được đặt** nếu dùng chung origin/key ở trên. Bucket `assignment-documents` vẫn private. |
| Hikari | `SPRING_DATASOURCE_HIKARI_MAXIMUMPOOLSIZE`, `SPRING_DATASOURCE_HIKARI_MINIMUMIDLE` | Dockerfile mặc định `4` và `0`. Chỉ đổi khi đã đo tải và hạn mức pooler. |
| JVM | `JAVA_TOOL_OPTIONS` | Dockerfile có cấu hình cho 512 MB. Nếu ghi đè ở Dashboard, cung cấp đủ các tham số muốn giữ. |
| TTL | `APP_SECURITY_JWT_ACCESSTOKENLIFETIME`, `APP_SECURITY_JWT_CLOCKTOLERANCE`, `APP_SECURITY_REFRESH_LIFETIME` | Tùy chọn. Mặc định 15 phút, 60 giây và 7 ngày. |
| SMTP | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM` | Relay đã duyệt, STARTTLS bắt buộc, cổng 587 mặc định. Trên Render Free, xác thực email, quên mật khẩu và nhắc học qua SMTP cổng 587 không hoạt động. |
| Liên hệ | `APP_CONTACT_ENABLED`, `APP_CONTACT_RECIPIENT` | Ban đầu `false`. Khi bật, cần SMTP, sender và địa chỉ nhận hợp lệ. |
| Google OAuth | `APP_GOOGLE_CALENDAR_CLIENT_ID`, `APP_GOOGLE_CALENDAR_CLIENT_SECRET`, `APP_GOOGLE_CALENDAR_REDIRECT_URI` | OAuth client Web trên Google Cloud và callback đi qua Vercel. Ví dụ `https://learn.example.org/api/v1/integrations/google-calendar/callback`. |
| Google OAuth | `APP_GOOGLE_CALENDAR_TOKEN_KEY_ID`, `APP_GOOGLE_CALENDAR_TOKEN_KEY_FILE` | ID khóa và path `/etc/secrets/google-calendar-token.base64`. Tệp chứa Base64 giải mã đúng 32 byte. |
| Google OAuth | `APP_GOOGLE_CALENDAR_SCOPES` | Tùy chọn. Giữ đúng mặc định `openid email https://www.googleapis.com/auth/calendar.app.created`. |
| Google Calendar | `APP_GOOGLE_CALENDAR_ENABLED`, `APP_GOOGLE_CALENDAR_SYNC_ENABLED`, `APP_GOOGLE_CALENDAR_INVITATIONS_ENABLED` | Ban đầu `false`. Bật theo từng điều kiện đã được duyệt. |
| Nhắc học | `APP_SESSION_REMINDERS_ENABLED`, `APP_SESSION_REMINDER_SITE_ORIGIN`, `APP_SESSION_REMINDER_FROM` | Ban đầu `false`. Khi bật cần mô hình chạy thường trực, SMTP, origin frontend HTTPS và sender. Nếu không đặt sender riêng, ứng dụng dùng `SMTP_FROM`. |

Thêm `jwt-private.pem`, `jwt-public.pem` và `supabase-ca.pem` qua **Render → Environment → Secret Files**. Lấy CA từ **Database → Settings → SSL Configuration** của Supabase Sydney, host và username từ **Connect → Session pooler**. HMAC đặt trong biến môi trường Render. Dùng khóa RSA và HMAC riêng cho đợt thử nghiệm, tạo và lưu trong thư mục riêng ngoài Git. Dockerfile không đọc secret khi build. Build context chỉ cho phép Maven Wrapper, POM và mã nguồn cần đóng gói. Kiểm tra runtime đọc tệp qua group 1000. Giữ service key, SMTP password và OAuth client secret trên Render. Với dữ liệu OAuth hiện có, giữ đúng ID/khóa mã hóa và client nếu cần tiếp tục dùng token cũ. Thay client hoặc khóa cần kế hoạch kết nối lại cho gia sư.

Relay SMTP trên máy Windows chỉ phục vụ đợt nghiệm thu cục bộ. Render cần relay được phê duyệt mà container có thể truy cập qua STARTTLS. Với đợt nghiệm thu gửi giới hạn, cấu hình `SPRING_PROFILES_ACTIVE=calendar-recipient-review` cùng `APP_REVIEW_TEACHER_ID`, `APP_REVIEW_COURSE_ID`, `APP_REVIEW_SESSION_ID`, `APP_REVIEW_STUDENT_ID`, `APP_REVIEW_ORGANIZER_EMAIL` và `APP_REVIEW_RECIPIENT_EMAIL`. Phạm vi thử này cần được duyệt trước khi bật các worker.

[Supabase PostgreSQL TLS](https://supabase.com/docs/guides/database/connecting-to-postgres) · [Storage access control](https://supabase.com/docs/guides/storage/security/access-control) · [Google OAuth Web Server](https://developers.google.com/identity/protocols/oauth2/web-server).

### Tạo khóa riêng cho đợt thử nghiệm

Trong một thư mục riêng ngoài repository, chạy ba lệnh OpenSSL sau. Có thể dùng `openssl.exe` đi kèm Git for Windows. Tệp HMAC chứa một dòng Base64. Nhập dòng này trực tiếp vào `APP_SECURITY_PASSWORDRESET_HMACSECRET` trong Dashboard. Thêm hai tệp PEM vào Secret Files theo đúng tên. Giữ khóa bí mật và HMAC trong thư mục chỉ tài khoản Windows của bạn truy cập được.

```sh
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out jwt-private.pem
openssl pkey -in jwt-private.pem -pubout -out jwt-public.pem
openssl rand -base64 -out password-reset-hmac.txt 32
```

## Vercel và rewrite cùng origin

Chọn repository GitHub, Root Directory `frontend`, Next.js preset và Node.js 24.x. Dùng `npm ci` và `npm run build`. Bật **Include source files outside of the Root Directory in the Build Step** vì bài kiểm thử demo khóa học được TypeScript kiểm tra và nhập JSON từ `backend/src/test/resources/demo-courses.json`. Chọn domain production chính thức trước khi build. Tắt tự động deploy production nếu chưa duyệt lần triển khai đầu. [Vercel monorepo FAQ](https://vercel.com/docs/monorepos/monorepo-faq).

Với đợt thử nghiệm, dùng một project Vercel **Hobby** riêng và một origin `vercel.app` ổn định cho mọi lần đăng nhập. Trong **Settings → Environments → Production → Branch Tracking**, chọn nhánh triển khai cho project thử nghiệm. Nếu lúc import Dashboard tự chọn `main`, để cấu hình API trống cho lần khởi tạo và chỉ kết nối backend sau khi đã đổi nhánh trong project thử nghiệm. Sau khi thêm biến, vào **Deployments → Create Deployment** và chọn đúng SHA từ nhánh triển khai. Xác nhận SHA trên trang chi tiết deployment. [Quản lý nhánh và deploy theo SHA trên Vercel](https://vercel.com/docs/git).

| Biến | Ví dụ | Vai trò |
| --- | --- | --- |
| `APP_DEPLOYMENT` | `production` | Kiểm tra origin HTTPS khi build. |
| `NEXT_PUBLIC_API_ORIGIN` | `https://learn.example.org` | Origin **frontend** khi bật rewrite. Bundle trình duyệt dùng URL này để gọi API cùng origin. |
| `API_REWRITE_TARGET_ORIGIN` | `https://elp-api.onrender.com` | Origin HTTPS của Render, chỉ dùng khi xây cấu hình server. |

Ba origin cấu hình dùng dạng chuẩn, không kèm path, slash cuối, query, fragment hoặc thông tin đăng nhập. Khi đổi một origin hoặc đích rewrite, cần build frontend lại. Cho truy cập qua domain frontend chính thức để browser gọi đúng origin. Preview kiểm tra auth cần bộ biến riêng khớp domain của môi trường Preview.

Next chuyển `/api/v1/:path*` sang cùng đường dẫn trên Render, giữ URL frontend trong trình duyệt. Cookie host-only được gắn với domain Vercel đã gửi yêu cầu. Giữ nguyên `SameSite=Lax`, `HttpOnly`, `Secure`, path cookie và header CSRF. Rewrite tắt CDN caching cho toàn bộ API. Google phải trả callback tới domain Vercel qua đường rewrite để trình duyệt gửi cookie ràng buộc OAuth. Các API JWT tiếp tục kiểm tra quyền tại Spring Boot. Nếu không đặt biến rewrite, cấu hình cũ dùng API origin trực tiếp vẫn hoạt động.

[Vercel rewrites](https://vercel.com/docs/routing/rewrites) · [Vercel opt-out caching cho rewrite](https://vercel.com/changelog/vercels-cdn-now-respects-cache-control-headers-from-external-origins-by-default) · [Vercel proxied request timeout](https://vercel.com/docs/limits#proxied-request-timeout).

## Nghiệm thu trước khi mở cho người dùng

- Xác nhận build đúng SHA đã duyệt. Kiểm tra health check, TLS, xác thực origin và kết nối JDBC từ Render. Đối chiếu V17 trước khi mở các luồng ghi.
- Kiểm tra trên domain Vercel thực việc nhận nhiều header `Set-Cookie`, login, refresh, logout, thao tác Admin cần CSRF và tải tệp PDF/DOCX tới 5 MiB. Kiểm tra `Cache-Control` với request riêng tư.
- Trên Render, mở **Metrics → Application Metrics → Memory** và ghi RAM nền, đỉnh RAM lúc gọi các API nghiệm thu, mốc giờ và trạng thái restart. Dùng tài khoản TEST hiện có. Kiểm tra thanh toán bằng trạng thái/biên nhận đã có và quyền lấy liên kết Meet. Kiểm tra tệp thật đi qua URL Vercel, với tài liệu 5 MiB có sẵn hoặc một bản nháp thử riêng đã được duyệt. [Render service metrics](https://render.com/docs/service-metrics).
- Kiểm tra callback Calendar và SMTP sau khi được duyệt tài khoản và đối tượng nhận thử. Theo dõi log và RAM trong kiểm tra có tải. Bật worker sau các bước này.
- Giữ Sydney hiện tại và quy trình quay lui về cùng revision đã kiểm thử. Các cài đặt Dashboard, dữ liệu Supabase, migrations và tác vụ gửi thư thuộc lần triển khai có phê duyệt riêng.
