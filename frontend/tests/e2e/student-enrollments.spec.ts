import { expect, test, type Page } from "@playwright/test";
import type { Enrollment } from "../../src/features/enrollment/enrollment";
import { calendarPage, calendarSessions } from "../support/student-calendar";
import { captureReview } from "../support/ui-review";
const row: Enrollment = { id: "9007199254740993", courseId: "42", courseTitle: "Khóa học thực", status: "PENDING", enrolledAt: null, seatReservedUntil: "2026-10-18T02:59:00Z", reservationExpired: true, cancelledAt: null, cancellationReason: null, createdAt: "2026-10-18T02:00:00Z", updatedAt: "2026-10-18T02:00:00Z" };
async function setup(page: Page, options: { role?: string; entry?: string; rememberMe?: boolean; failure?: number; mutation?: string; empty?: boolean; paginated?: boolean; renewalGate?: Promise<void>; readEnrollment?: () => Enrollment } = {}) {
  await page.clock.setFixedTime(new Date("2026-10-18T03:00:00Z"));
  const calls: string[] = [];
  let current: Enrollment = { ...row };
  let remembered = false;
  await page.route("**/api/v1/**", async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    calls.push(`${request.method()} ${path}`);
    if (path.endsWith("/csrf")) return route.fulfill({ json: { token: "fixture" } });
    if (path.endsWith("/refresh") && remembered) { remembered = false; return route.fulfill({ json: { accessToken: "fixture", tokenType: "Bearer" } }); }
    if (path.endsWith("/login")) { remembered = !!route.request().postDataJSON()?.rememberMe; return route.fulfill({ json: { accessToken: "fixture", tokenType: "Bearer" } }); }
    if (path.endsWith("/users/me")) return route.fulfill({ json: { id: "1", role: options.role ?? "STUDENT", emailVerified: false } });
    if (options.role === "TEACHER" && path === "/api/v1/teacher/onboarding" && request.method() === "GET") {
      expect(request.headers().authorization).toBe("Bearer fixture");
      return route.fulfill({ json: { applicationId: "1", status: "APPROVED", submittedAt: "2026-10-01T00:00:00Z", reviewedAt: "2026-10-02T00:00:00Z", rejectionReason: null } });
    }
    if (path.endsWith("/profile")) return route.fulfill({ json: { fullName: "Học viên", email: "fixture@example.invalid" } });
    if (path.includes("/student/enrollments")) {
      expect(request.headers().authorization).toBe("Bearer fixture");
      if (options.failure) return route.fulfill({ status: options.failure, json: { code: "ACCESS_DENIED", message: "Denied" } });
      if(path.endsWith("/payments/latest"))return route.fulfill({status:204});
      if(path.endsWith("/assignments") && request.method() === "GET")return route.fulfill({json:{items:[],page:0,size:20,hasNext:false}});
      if (request.method() === "POST") {
        expect(request.postData()).toBeNull();
        if (options.mutation === "network") return route.abort();
        if (options.mutation) return route.fulfill({ status: 409, json: { code: options.mutation, message: "Conflict" } });
        if (options.renewalGate && path.endsWith("/renew")) await options.renewalGate;
        current = path.endsWith("/renew") ? { ...current, reservationExpired: false, seatReservedUntil: "2026-10-18T03:15:00Z" }
          : { ...current, status: "CANCELLED", cancelledAt: "2026-10-18T03:00:00Z" };
        return route.fulfill({ json: current });
      }
      const snapshot = options.readEnrollment?.() ?? current;
      if (path.endsWith("/9007199254740993")) return route.fulfill({ json: snapshot });
      if (path !== "/api/v1/student/enrollments") return route.fulfill({ status: 404, json: { code: "ENROLLMENT_NOT_FOUND", message: "Not found" } });
      const query = new URL(request.url()).searchParams;
      const index = Number(query.get("page") ?? "0");
      const items = options.paginated ? index === 0
        ? Array.from({ length: 20 }, (_, i) => ({ ...row, id: String(100 + i), courseTitle: `Khóa trang một ${i + 1}` }))
        : [{ ...row, id: "200", courseTitle: "Khóa trang hai" }] : [snapshot];
      return route.fulfill({ json: { items: options.empty ? [] : items.filter(item => !query.has("status") || item.status === query.get("status")), page: index, size: 20, hasNext: !!options.paginated && index === 0 } });
    }
    return route.fulfill({ status: 404, json: { code: "NOT_FOUND", message: "Not found" } });
  });
  await page.goto(options.entry ?? "/account");
  if (options.entry) await expect(page).toHaveURL(url => url.pathname === "/login" && url.searchParams.get("next") === options.entry);
  await page.getByLabel("Email", { exact: true }).fill("fixture@example.invalid");
  await page.getByLabel("Mật khẩu", { exact: true }).fill("fixture-password");
  await page.getByLabel("Ghi nhớ đăng nhập").setChecked(options.rememberMe ?? true);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  if (!options.role && options.entry) {
    await expect(page).toHaveURL(url => url.pathname + url.search === options.entry);
    return calls;
  }
  if (!options.role) {
    await expect(page).toHaveURL(/\/student\/dashboard$/);
    await expect(page.locator("[data-dashboard-account] summary")).toBeVisible();
    await expect(page.getByRole("heading",{name:/Xin chào,/})).toBeVisible();
    await expect(page.locator("[data-dashboard-layout]")).toBeVisible();
    const toggle = page.locator('[data-dashboard-toggle]');
    if (await toggle.isVisible() && await toggle.getAttribute("aria-expanded") === "false") await toggle.click();
    await page.getByRole("navigation",{name:"Điều hướng học viên",exact:true}).getByRole("link", { name: "Khóa học của tôi", exact: true }).click();
    if (options.failure !== 401) await expect(page).toHaveURL(/\/student\/enrollments$/);
  } else {
    await expect(page.locator("[data-dashboard-layout]")).toBeAttached();
    await expect(page.locator("[data-dashboard-account] summary")).toBeVisible();
  }
  return calls;
}
test("expired detail renews explicitly and preserves dashboard on desktop/mobile", async ({ page }) => {
  const calls = await setup(page);
  await expect(page.getByText("Giữ chỗ đã hết hạn.", { exact: true })).toBeVisible();
  expect(calls.filter(call => call.startsWith("POST /api/v1/student"))).toHaveLength(0);
  await page.getByRole("link", { name: "Xem đăng ký", exact: true }).click();
  await expect(page).toHaveURL(/enrollments\?id=9007199254740993$/);
  await page.getByRole("button", { name: "Gia hạn giữ chỗ", exact: true }).click();
  await expect(page.getByText("Đã cập nhật thời hạn giữ chỗ.", { exact: true })).toBeVisible();
  await expect(page.getByText("Còn 15 phút 0 giây", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Gia hạn giữ chỗ", exact: true })).toHaveCount(0);
  let creates=0;
  const payment={id:"7",enrollmentId:row.id,status:"PENDING",currency:"VND",finalAmount:"120000",transferReference:"ELPFIXTURE",bankName:"Bank",accountNumber:"00123456",accountHolderName:"Teacher",expiresAt:"2026-10-18T03:15:00Z"};
  await page.route("**/student/enrollments/*/payments",route=>{
    expect(route.request().method()).toBe("POST");expect(route.request().postData()).toBeNull();
    expect(route.request().headers().authorization).toBe("Bearer fixture");creates++;
    return route.fulfill({status:201,json:payment});
  });
  await page.getByRole("button",{name:"Tạo yêu cầu thanh toán"}).click();
  await page.getByRole("button",{name:"Xác nhận số tiền thanh toán"}).click();
  await expect(page.getByText(/Nội dung chuyển khoản: ELPFIXTURE/)).toBeVisible();
  expect(creates).toBe(1);
  await page.route("**/student/payments/7/qr-image",route=>{
    expect(route.request().headers().authorization).toBe("Bearer fixture");
    return route.fulfill({contentType:"image/png",body:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=","base64")});
  });
  await page.getByRole("button",{name:"VietQR thanh toán khóa học"}).click();
  await expect(page.getByRole("img",{name:"VietQR thanh toán khóa học"})).toBeVisible();
  await expect(page.getByRole("button",{name:"Mở khóa học"})).toHaveCount(0);
  await page.route("**/payments/latest",route=>route.fulfill({json:{id:"7"}}));
  await page.route("**/student/payments/7",route=>route.fulfill({json:{...payment,status:"CONFIRMED"}}));
  await page.getByRole("button",{name:"Tải lại thanh toán"}).click();
  await expect(page.getByText("Đã xác nhận",{exact:true})).toBeVisible();
  await expect(page.getByRole("img",{name:"VietQR thanh toán khóa học"})).toHaveCount(0);
  await page.route("**/student/enrollments/"+row.id,route=>route.fulfill({json:{...row,status:"ACTIVE"}}));
  await page.route("**/course-access",route=>route.fulfill({json:{meetUrl:"https://meet.google.com/abc-defg-hij"}}));
  await page.getByRole("button",{name:"Tải lại đăng ký"}).click();
  await page.getByRole("tab",{name:"Học phí & Thanh toán",exact:true}).click();
  await page.getByRole("button",{name:"Mở khóa học"}).click();
  await expect(page.getByRole("link",{name:"Vào lớp qua Google Meet"})).toHaveAttribute("href","https://meet.google.com/abc-defg-hij");
  await expect(page.locator("[data-dashboard-layout]")).toBeAttached();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test("cancellation requires confirmation and never activates", async ({ page }) => {
  const calls = await setup(page);
  await page.getByRole("button", { name: "Hủy đăng ký", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Giữ đăng ký", exact: true }).click();
  expect(calls.filter(call => call.endsWith("/cancel"))).toHaveLength(0);
  await page.getByRole("button", { name: "Hủy đăng ký", exact: true }).click();
  await page.getByRole("button", { name: "Xác nhận hủy", exact: true }).click();
  await expect(page.getByRole("article").getByText("Đã hủy", { exact: true })).toBeVisible();
  expect(calls.filter(call => call.endsWith("/cancel"))).toHaveLength(1);
  expect(calls.some(call => call.includes("/payments") || call.includes("/activate"))).toBe(false);
});
for (const mutation of ["COURSE_FULL", "network"]) test(`mutation ${mutation} requires explicit reload`, async ({ page }) => {
  const calls = await setup(page, { mutation });
  await page.getByRole("button", { name: "Gia hạn giữ chỗ", exact: true }).click();
  await expect(page.getByText(/Vui lòng tải lại đăng ký thành công/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Gia hạn giữ chỗ", exact: true })).toHaveCount(0);
  expect(calls.filter(call => call.endsWith("/renew"))).toHaveLength(1);
  await page.getByRole("button", { name: "Tải lại đăng ký", exact: true }).click();
  await expect(page.getByRole("button", { name: "Gia hạn giữ chỗ", exact: true })).toBeVisible();
});
for (const failure of [401, 403, 404]) test(`private reads deny ${failure} without content disclosure`, async ({ page }) => {
  const calls = await setup(page, { failure });
  if (failure === 401) {
    await expect(page).toHaveURL(/\/login\?next=%2Fstudent%2Fenrollments$/);
    await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
    expect(calls).toContain("GET /api/v1/student/enrollments");
  }
  else await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
  await expect(page.getByText("Khóa học thực", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Gia hạn giữ chỗ", exact: true })).toHaveCount(0);
});
test("empty enrollments are not sample courses", async ({ page }) => {
  await setup(page, { empty: true });
  await expect(page.getByText("Bạn chưa đăng ký khóa học nào.", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Phân trang đăng ký")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Hủy đăng ký", exact: true })).toHaveCount(0);
});

async function navigate(page: Page, path: string) {
  await page.goto(path);
}
test("pagination returns correct next and previous page data", async ({ page }) => {
  await setup(page, { paginated: true });
  await expect(page.getByRole("heading", { name: "Khóa trang một 1", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Trang trước", exact: true })).toBeDisabled();
  const next = page.waitForRequest(request => new URL(request.url()).searchParams.get("page") === "1");
  await page.getByRole("button", { name: "Trang sau", exact: true }).click(); await next;
  await expect(page.getByRole("heading", { name: "Khóa trang hai", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Khóa trang một 1", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Trang sau", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Trang trước", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Khóa trang một 1", exact: true })).toBeVisible();
});
test("Teacher cannot open Student enrollment management", async ({ page }) => {
  const calls = await setup(page, { role: "TEACHER" });
  await navigate(page, "/student/enrollments");
  await expect(page).toHaveURL(/\/student\/enrollments$/);
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("Trang đăng ký chỉ dành cho học viên.");
  expect(calls).toContain("GET /api/v1/teacher/onboarding");
  expect(calls.some(call => call.includes("/student/enrollments"))).toBe(false);
  await expect(page.getByRole("region", { name: "Quản lý đăng ký" })).toHaveCount(0);
});
test("another Student detail is rejected without retaining previous content", async ({ page }) => {
  const calls = await setup(page);
  await expect(page.getByRole("heading", { name: row.courseTitle, exact: true })).toBeVisible();
  await navigate(page, "/student/enrollments?id=999");
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("Không tìm thấy đăng ký mà bạn được phép truy cập.");
  expect(calls).toContain("GET /api/v1/student/enrollments/999");
  await expect(page.getByText(row.courseTitle, { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Gia hạn giữ chỗ", exact: true })).toHaveCount(0);
});
test("delayed renewal sends one mutation despite repeated activation", async ({ page }) => {
  let release!: () => void;
  const renewalGate = new Promise<void>(resolve => { release = resolve; });
  const calls = await setup(page, { renewalGate });
  const button = page.getByRole("button", { name: "Gia hạn giữ chỗ", exact: true });
  try {
    await button.evaluate(element => { (element as HTMLButtonElement).click(); (element as HTMLButtonElement).click(); });
    await expect.poll(() => calls.filter(call => call.endsWith("/renew")).length).toBe(1);
    await expect(button).toBeDisabled();
    await button.evaluate(element => (element as HTMLButtonElement).click());
    expect(calls.filter(call => call.endsWith("/renew"))).toHaveLength(1);
  } finally { release(); }
  await expect(page.getByText("Đã cập nhật thời hạn giữ chỗ.", { exact: true })).toBeVisible();
  expect(calls.filter(call => call.endsWith("/renew"))).toHaveLength(1);
});
test("anonymous direct entry requires login without protected API requests", async ({ page }) => {
  const calls: string[] = [];
  await page.route("**/api/v1/**", route => { calls.push(route.request().url()); return route.abort(); });
  await page.goto("/student/enrollments");
  await expect(page).toHaveURL(/\/login\?next=%2Fstudent%2Fenrollments$/);
  await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
  expect(calls.some(call => call.includes("/student/enrollments"))).toBe(false);
});

test("Student returns to the filtered enrollment list after login", async ({page}) => {
  await setup(page, {entry: "/student/enrollments?status=ACTIVE"});
  const filters = page.getByRole("navigation", {name:"Lọc khóa học theo trạng thái"});
  await expect(filters.getByRole("link", {name:"Đang tham gia"})).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", {name:"Không có khóa học ở trạng thái này."})).toBeVisible();
  const pending = page.waitForRequest(request => {
    const url = new URL(request.url());
    return url.pathname === "/api/v1/student/enrollments" && url.searchParams.get("status") === "PENDING" && url.searchParams.get("page") === "0";
  });
  await filters.getByRole("link", {name:"Chờ thanh toán"}).click();
  await pending;
  await expect(page.getByRole("heading", {name:row.courseTitle})).toBeVisible();
  await filters.getByRole("link", {name:"Tất cả"}).click();
  await expect(filters.getByRole("link", {name:"Tất cả"})).toHaveAttribute("aria-current", "page");
});

test("Student enrollment receipt return survives login and stays Student-only", async ({page}) => {
  await setup(page, {entry: `/student/enrollments?id=${row.id}`});
  await expect(page.getByRole("heading", {name:row.courseTitle, exact:true})).toBeVisible();
});

test("Teacher signing in at a Student enrollment link stays in the Teacher dashboard", async ({page}) => {
  await setup(page, {entry: `/student/enrollments?id=${row.id}`, role: "TEACHER"});
  await expect(page).toHaveURL(/\/teacher$/);
});
test("refresh clears in-memory session and hides Enrollment content", async ({ page }) => {
  const calls = await setup(page, { rememberMe: false });
  await expect(page.getByRole("heading", { name: row.courseTitle, exact: true })).toBeVisible();
  const before = calls.filter(call => call.includes("/student/enrollments")).length;
  await page.reload();
  await expect(page).toHaveURL(/\/login\?next=%2Fstudent%2Fenrollments$/);
  await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
  await expect(page.getByText(row.courseTitle, { exact: true })).toHaveCount(0);
  expect(calls.filter(call => call.includes("/student/enrollments"))).toHaveLength(before);
  expect(calls).not.toContain("POST /api/v1/auth/refresh");
});
test("cancellation dialog supports keyboard Escape and restores focus", async ({ page }) => {
  const calls = await setup(page);
  const trigger = page.getByRole("button", { name: "Hủy đăng ký", exact: true });
  await trigger.focus(); await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("button", { name: "Giữ đăng ký", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Xác nhận hủy", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(trigger).toBeFocused();
  expect(calls.filter(call => call.endsWith("/cancel"))).toHaveLength(0);
});

const sampleCourse = "Giao tiếp cơ bản · Dữ liệu minh họa";
const room = "https://meet.google.com/abc-defg-hij";
const paidAt = "2026-10-18T03:00:01Z";
const pendingEnrollment: Enrollment = { ...row, courseTitle: sampleCourse, reservationExpired: false, seatReservedUntil: "2026-10-18T03:15:00Z" };

test("@enrolled-learning the course title opens the roadmap and only this course's authorized sessions", async ({page}, info) => {
  const enrollment: Enrollment = {...pendingEnrollment, status:"ACTIVE", enrolledAt:paidAt, seatReservedUntil:null};
  const calls = await setup(page,{readEnrollment:()=>enrollment});
  const teacher = "Gia sư minh họa";
  const topic = {title:"Giới thiệu trong buổi phỏng vấn",description:"Thực hành giới thiệu kinh nghiệm bằng tiếng Anh."};
  await page.route("**/api/v1/public/courses/42", route=>route.fulfill({json:{
    course:{id:"42",name:sampleCourse,description:"Thực hành giao tiếp với nhà tuyển dụng.",category:{id:"4",name:"Giao tiếp"},
      teacher:{id:"21",fullName:teacher},tuition:{amount:"500000.00",currency:"VND"},timezone:"Asia/Ho_Chi_Minh",plannedStartDate:"2026-10-18",sessionCount:2},
    rules:[{id:"81",dayOfWeek:7,startTime:"19:00:00",endTime:"20:30:00"}],
    outline:{introduction:"Luyện hội thoại qua các tình huống nghề nghiệp.",objectives:"Trình bày kinh nghiệm làm việc.",audience:"Người đi làm",requirements:"Trình độ cơ bản",outcomes:"Thực hành phỏng vấn.",stages:[{title:"Giao tiếp nơi công sở",topics:[topic]}]}
  }}));
  await page.route("**/student/enrollments/*/payments/latest",route=>route.fulfill({json:{id:"7"}}));
  await page.route("**/student/payments/7",route=>route.fulfill({json:{id:"7",enrollmentId:row.id,status:"CONFIRMED",currency:"VND",finalAmount:"500000",expiresAt:paidAt}}));
  const anotherTitle = "Buổi thuộc khóa học khác";
  const sessions = [{...calendarSessions[0],courseTitle:sampleCourse,teacherDisplayName:teacher},
    {...calendarSessions[2],sessionNumber:2,courseTitle:sampleCourse,teacherDisplayName:teacher},
    {...calendarSessions[1],courseId:"999",title:anotherTitle}];
  await page.route("**/student/calendar/sessions?*",route=>{
    expect(route.request().headers().authorization).toBe("Bearer fixture");
    return route.fulfill({json:calendarPage(new URL(route.request().url()),sessions)});
  });
  let joinRequests=0;
  await page.route("**/student/sessions/101/join",route=>{
    expect(route.request().method()).toBe("GET");
    expect(route.request().headers().authorization).toBe("Bearer fixture");
    joinRequests++;
    return route.fulfill({status:403,json:{code:"ACCESS_DENIED",message:"PRIVATE_FIXTURE_DETAIL"}});
  });
  await page.getByRole("link",{name:sampleCourse,exact:true}).click();
  await expect(page).toHaveURL(new RegExp("enrollments\\?id="+row.id+"$"));
  await expect(page.getByRole("heading",{level:1,name:sampleCourse,exact:true})).toBeVisible();
  await expect(page.getByRole("tab",{name:"Học tập",exact:true})).toHaveAttribute("aria-selected","true");
  for(const section of ["Tổng quan khóa học","Lộ trình khóa học","Lịch học của khóa"])
    await expect(page.getByRole("heading",{name:section,exact:true})).toBeVisible();
  for(const section of ["Bài tập","Thông tin học phí"])
    await expect(page.getByRole("heading",{name:section,exact:true})).toHaveCount(0);
  await expect(page.getByText(teacher,{exact:false}).first()).toBeVisible();
  const lesson=page.locator("details").filter({has:page.locator("summary").filter({hasText:topic.title})});
  await expect(lesson.locator("summary")).toBeVisible();
  if(await lesson.getAttribute("open")===null)await lesson.locator("summary").click();
  await expect(lesson).toContainText(topic.description);
  const schedule=page.getByRole("region",{name:"Lịch học của khóa",exact:true});
  await expect(schedule).toContainText(sessions[0].title!);
  await expect(schedule).toContainText(sessions[1].title!);
  await expect(schedule.getByText(anotherTitle,{exact:true})).toHaveCount(0);
  await expect(page.locator('a[href*="meet.google.com"]')).toHaveCount(0);
  expect(joinRequests).toBe(0);
  const join=schedule.getByRole("button",{name:"Tham gia Google Meet",exact:true});
  await expect(join).toHaveCount(1);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await captureReview(page,info,"student-enrolled-learning-fixture");
  await join.click();
  await expect(schedule.getByRole("alert")).toBeVisible();
  await expect(page.locator('a[href*="meet.google.com"]')).toHaveCount(0);
  await expect(page.getByText("PRIVATE_FIXTURE_DETAIL")).toHaveCount(0);
  expect(calls.filter(call=>call.startsWith("POST /api/v1/student/"))).toEqual([]);
  expect(joinRequests).toBe(1);
});

test("@enrolled-learning an active enrollment can retry a failed receipt read without being asked to pay", async ({page}) => {
  const enrollment: Enrollment = {...pendingEnrollment,status:"ACTIVE",enrolledAt:paidAt,seatReservedUntil:null};
  await setup(page,{readEnrollment:()=>enrollment});
  let reads=0;
  await page.route("**/student/enrollments/*/payments/latest",route=>{
    expect(route.request().method()).toBe("GET");
    return ++reads===1 ? route.fulfill({status:503,json:{code:"SERVICE_UNAVAILABLE"}}) : route.fulfill({status:204});
  });
  await page.getByRole("link",{name:sampleCourse,exact:true}).click();
  await expect(page.getByRole("tabpanel",{name:"Học tập",exact:true})).toBeVisible();
  expect(reads).toBe(0);
  await page.getByRole("tab",{name:"Học phí & Thanh toán",exact:true}).click();
  const fees=page.getByRole("region",{name:"Thông tin học phí",exact:true});
  await expect(fees.getByRole("alert")).toBeVisible();
  await expect(fees.getByRole("button",{name:"Tải lại thanh toán",exact:true})).toHaveCount(0);
  await fees.getByRole("button",{name:"Tải lại thông tin học phí",exact:true}).click();
  await expect(fees.getByText("Chưa có thông tin giao dịch.")).toBeVisible();
  await expect(fees.getByText("Đã xác nhận",{exact:true})).toHaveCount(0);
  await expect(fees.getByRole("button")).toHaveCount(0);
  expect(reads).toBe(2);
});

test("@student-course-access an open My Courses list picks up a confirmed enrollment", async ({ page }) => {
  let enrollment = pendingEnrollment;
  const calls = await setup(page, { readEnrollment: () => enrollment });
  await expect(page.getByRole("article").getByText("Chờ thanh toán", { exact: true })).toBeVisible();
  enrollment = { ...enrollment, status: "ACTIVE", enrolledAt: paidAt, seatReservedUntil: null, updatedAt: paidAt };
  await expect(page.getByRole("article").getByText("Đang tham gia", { exact: true })).toBeVisible({ timeout: 12_000 });
  await expect(page.getByRole("button", { name: "Hủy đăng ký" })).toHaveCount(0);
  expect(calls.filter(call => call.startsWith("POST /api/v1/student"))).toEqual([]);
});

test("@student-course-access an open assignment tab unlocks only when the API reports an active enrollment", async ({page}) => {
  let enrollment = pendingEnrollment;
  const calls = await setup(page, {readEnrollment: () => enrollment});
  await page.getByRole("link", {name:"Xem đăng ký",exact:true}).click();
  await page.getByRole("tab", {name:"Bài tập",exact:true}).click();
  const assignments = page.getByRole("tabpanel", {name:"Bài tập",exact:true});
  await expect(assignments).toContainText("Bài tập sẽ mở khi thanh toán được xác nhận");
  expect(calls.filter(call => call.endsWith("/assignments"))).toEqual([]);
  const feeReads = () => calls.filter(call => call.endsWith("/payments/latest")).length;
  const initialFeeReads = feeReads();
  enrollment = {...enrollment, status:"ACTIVE", enrolledAt:paidAt, seatReservedUntil:null, updatedAt:paidAt};
  await expect(assignments.getByRole("heading", {name:"Chưa có bài tập",exact:true})).toBeVisible({timeout:15_000});
  await expect(page.getByRole("region", {name:"Thông tin học phí",exact:true})).toHaveCount(0);
  expect(feeReads()).toBe(initialFeeReads);
  expect(calls.filter(call => call.endsWith("/assignments"))).toEqual([`GET /api/v1/student/enrollments/${row.id}/assignments`]);
  expect(calls.filter(call => call.startsWith("POST /api/v1/student/"))).toEqual([]);
});

for (const overdue of [false, true]) test(`@student-course-access ${overdue ? "overdue" : "pending"} payment becomes active only from a confirmed server snapshot`, async ({ page }, info) => {
  let enrollment: Enrollment = { ...(overdue ? row : pendingEnrollment), courseTitle: sampleCourse };
  let paymentStatus = overdue ? "EXPIRED" : "PENDING";
  const writes: string[] = [];
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (request.method() !== "GET" && /^\/api\/v1\/(student|teacher)\//.test(path)) writes.push(path);
  });
  await setup(page, { readEnrollment: () => enrollment });
  const payment = { id: "7", enrollmentId: row.id, currency: "VND", finalAmount: "500000",
    bankName: "Ngân hàng minh họa", accountNumber: "00001234", accountHolderName: "GIA SU MINH HOA",
    transferReference: "ELP-FIXTURE-7", expiresAt: enrollment.seatReservedUntil };
  await page.route("**/student/enrollments/*/payments/latest", route => route.fulfill({ json: { id: payment.id } }));
  await page.route("**/student/payments/7", route => {
    expect(route.request().headers().authorization).toBe("Bearer fixture");
    return route.fulfill({ json: { ...payment, status: paymentStatus } });
  });
  let accessReads = 0;
  await page.route("**/student/enrollments/*/course-access", route => {
    accessReads++;
    expect(route.request().method()).toBe("GET");
    expect(route.request().headers().authorization).toBe("Bearer fixture");
    return enrollment.status === "ACTIVE" && paymentStatus === "CONFIRMED"
      ? route.fulfill({ json: { meetUrl: room } })
      : route.fulfill({ status: 403, json: { code: "ACCESS_DENIED", message: "Denied" } });
  });
  await page.route("https://meet.google.com/**", route => route.fulfill({ contentType: "text/html", body: "Phòng học minh họa" }));
  await page.getByRole("link", { name: "Xem đăng ký", exact: true }).click();
  await expect(page.getByRole("tab",{name:"Học phí & Thanh toán",exact:true})).toHaveAttribute("aria-selected","true");
  const paymentPanel = page.getByRole("region", { name: "Thanh toán khóa học" });
  await expect(paymentPanel.getByText(overdue ? "Đã hết hạn" : "Đang chờ xác nhận thanh toán", { exact: true })).toBeVisible();
  await expect(paymentPanel.getByRole("button", {name:"Tải lại thanh toán",exact:true})).toBeVisible();
  await expect(page.getByRole("region",{name:"Lịch học của khóa",exact:true}).getByRole("button",{name:"Tham gia Google Meet",exact:true})).toHaveCount(0);
  await expect(paymentPanel.getByRole("button", { name: "Mở khóa học" })).toHaveCount(0);
  await expect(page.locator('a[href*="meet.google.com"]')).toHaveCount(0);
  if (overdue) {
    await expect(page.getByText("Giữ chỗ đã hết hạn.", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "VietQR thanh toán khóa học" })).toHaveCount(0);
  }
  expect(accessReads).toBe(0);
  await captureReview(page, info, overdue ? "student-access-overdue-fixture" : "student-access-pending-fixture");

  // One out-of-band Teacher decision commits both records. The Student sends no activation request.
  enrollment = { ...enrollment, status: "ACTIVE", enrolledAt: paidAt, seatReservedUntil: null, reservationExpired: false, updatedAt: paidAt };
  paymentStatus = "CONFIRMED";
  if (overdue) await paymentPanel.getByRole("button", {name:"Tải lại thanh toán",exact:true}).click();
  const receipt = page.getByRole("region",{name:"Thông tin học phí",exact:true});
  await expect(receipt.getByRole("heading", { name: "Đăng ký khóa học thành công" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Đang tham gia", { exact: true })).toBeVisible();
  await expect(receipt.getByText("Đã xác nhận", { exact: true })).toBeVisible();
  await expect(page.getByRole("button",{name:"Tải lại thanh toán",exact:true})).toHaveCount(0);
  await expect(page.getByRole("button", { name: "VietQR thanh toán khóa học" })).toHaveCount(0);
  expect(accessReads).toBe(0);
  await expect(page.locator('a[href*="meet.google.com"]')).toHaveCount(0);
  const scheduleLink = receipt.getByRole("link", { name: "Xem lịch học", exact: true });
  await expect(scheduleLink).toHaveAttribute("href", "/student/dashboard/schedule");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (!overdue) await captureReview(page, info, "student-access-confirmed-fixture");
  await receipt.getByRole("button", { name: "Mở khóa học", exact: true }).click();
  await expect(receipt.getByRole("link", { name: "Vào lớp qua Google Meet" })).toHaveAttribute("href", room);
  expect(accessReads).toBe(1);

  const lesson = { ...calendarSessions[0], courseTitle: sampleCourse };
  await page.route("**/student/calendar/sessions?*", route => {
    expect(route.request().headers().authorization).toBe("Bearer fixture");
    return route.fulfill({ json: calendarPage(new URL(route.request().url()), [lesson]) });
  });
  await scheduleLink.click();
  const session = page.locator(`#lich-hoc #session-${lesson.id}`);
  await expect(session.getByRole("heading", { name: lesson.title ?? `Buổi ${lesson.sessionNumber}`, exact: true })).toBeVisible();
  const join = session.getByRole("button", { name: "Tham gia Google Meet", exact: true });
  await expect(join).toBeVisible();
  await expect(page.locator('a[href*="meet.google.com"]')).toHaveCount(0);
  let joins = 0;
  await page.route("**/student/sessions/101/join", route => {
    expect(route.request().method()).toBe("GET");
    expect(route.request().headers().authorization).toBe("Bearer fixture");
    joins++;
    return overdue
      ? route.fulfill({ status: 403, json: { code: "ACCESS_DENIED", message: "PRIVATE_FIXTURE_DETAIL" } })
      : route.fulfill({ json: { meetUrl: room } });
  });
  if (!overdue) await captureReview(page, info, "student-access-schedule-fixture");
  await join.click();
  if (overdue) {
    await expect(session.getByRole("alert")).toBeVisible();
    await expect(page.locator('a[href*="meet.google.com"]')).toHaveCount(0);
    await expect(page.getByText("PRIVATE_FIXTURE_DETAIL")).toHaveCount(0);
  } else await expect(page).toHaveURL(room);
  expect(joins).toBe(1);
  expect(writes).toEqual([]);
});
