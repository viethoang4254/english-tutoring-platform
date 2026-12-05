import { teacherPanel, openTeacher } from "../support/teacher-navigation";
import { captureReview } from "../support/ui-review";
import { test, expect, type Page } from "@playwright/test";
const id="9007199254740993";
const course={id,name:"Khóa học mẫu kiểm thử",status:"DRAFT",category:{id:"9",name:"Danh mục cũ",active:false},description:"Nội dung kiểm thử",tuition:{amount:"9999999999999.99",currency:"VND"},minStudents:1,maxStudents:150,sessionCount:200,plannedStartDate:"2026-12-01",timezone:"Asia/Ho_Chi_Minh",discount:null};
async function open(page:Page) {
  await page.route("**/api/v1/**",route=>{
    const path=new URL(route.request().url()).pathname;
    if(path.endsWith("/csrf"))return route.fulfill({json:{token:"fixture"}});
    if(path.endsWith("/login"))return route.fulfill({json:{accessToken:"fixture",tokenType:"Bearer"}});
    if(path.endsWith("/users/me"))return route.fulfill({json:{id:"1",role:"TEACHER",emailVerified:true}});
    if(path.endsWith("/teacher/onboarding"))return route.fulfill({json:{applicationId:"1",status:"APPROVED",submittedAt:"2026-01-01T00:00:00Z",reviewedAt:null,rejectionReason:null}});
    return route.fulfill({status:404,json:{code:"NOT_FOUND",message:"Unavailable"}});
  });
  await page.goto("/account");
  await page.getByLabel("Email",{exact:true}).fill("teacher@example.invalid");
  await page.getByLabel("Mật khẩu",{exact:true}).fill("fixture-password");
  await page.getByRole("button",{name:"Đăng nhập",exact:true}).click();
  await openTeacher(page);
}
test("@course-invitations Teacher sees automatic invitations and refreshes course progress",async({page},info)=>{
  await open(page);
  const published={...course,status:"PUBLISHED",name:"Tiếng Anh trong công việc"};
  await page.route(url=>url.pathname==="/api/v1/teacher/courses"||url.pathname==="/api/v1/teacher/courses/"+id,r=>r.fulfill({json:new URL(r.request().url()).pathname.endsWith(id)
    ?published:{items:[published],page:0,size:20,hasNext:false}}));
  let connected=false, synced=false;
  await page.route(url=>url.pathname==="/api/v1/integrations/google-calendar"||url.pathname.startsWith("/api/v1/integrations/google-calendar/courses/"),r=>{
    const path=new URL(r.request().url()).pathname;
    expect(r.request().headers().authorization).toBe("Bearer fixture");
    expect(r.request().method()).toBe("GET");
    if(path.endsWith("/google-calendar"))return r.fulfill({json:{csrfToken:"calendar-fixture",connection:{
      email:connected?"teacher@example.invalid":null,status:connected?"CONNECTED":"DISCONNECTED",synchronizationAvailable:connected}}});
    if(path.endsWith("/courses/"+id+"/overview"))return r.fulfill({json:{eligibleStudents:connected?4:0,invitationsEnabled:true,remindersEnabled:false,
      sessions:connected?[{number:1,start:"2030-01-01T02:00:00Z",end:"2030-01-01T03:00:00Z",status:"SCHEDULED",
        syncState:synced?"SYNCED":"PENDING"}]:[]}});
    expect(path).toBe("/api/v1/integrations/google-calendar/courses/"+id+"/invitations");
    expect(connected).toBe(true);
    return r.fulfill({json:{pending:synced?0:1,synchronizedSessions:synced?1:0,failed:0}});
  });
  await teacherPanel(page,"Quản lý khóa học");
  await page.getByRole("button",{name:"Xem chi tiết",exact:true}).click();
  await page.route("**/teacher/courses/"+id+"/enrollments?*",r=>r.fulfill({json:{items:[],page:0,size:20,hasNext:false}}));
  const sections=page.getByRole("navigation",{name:"Các phần của khóa học"});
  await expect(sections.getByRole("button",{name:"Tổng quan",exact:true})).toHaveAttribute("aria-pressed","true");
  for(const button of await sections.getByRole("button").all())expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await captureReview(page,info,"teacher-course-overview");
  await sections.getByRole("button",{name:"Học viên",exact:true}).click();
  await expect(page.getByRole("region",{name:"Học viên khóa học"})).toContainText("Chưa có học viên đăng ký khóa học này.");
  await sections.getByRole("button",{name:"Buổi học",exact:true}).click();await page.getByText("Lời mời và nhắc lịch",{exact:true}).click();
  await expect(sections.getByRole("button",{name:"Buổi học",exact:true})).toHaveAttribute("aria-pressed","true");
  const panel=page.getByRole("region",{name:"Lời mời theo khóa học"});
  const metric=(label:string)=>panel.locator("dl > div").filter({
    has:page.getByText(label,{exact:true})
  }).getByRole("definition");
  await expect(page.getByRole("button",{name:"Kết nối Google Calendar",exact:true})).toHaveCount(0);
  await expect(panel.getByText("Chưa có buổi học sắp tới.")).toBeVisible();
  await expect(metric("Học viên đủ điều kiện")).toHaveText("0");
  await expect(panel.getByRole("button",{name:"Đồng bộ lời mời",exact:true})).toHaveCount(0);
  connected=true;
  await page.getByRole("button",{name:"Cài đặt",exact:true}).click();
  await expect(page.getByRole("region",{name:"Kết nối Google Calendar",exact:true})).toHaveCount(0);
  await expect(page.getByRole("button",{name:"Kết nối Google Calendar",exact:true})).toHaveCount(0);
  await sections.getByRole("button",{name:"Buổi học",exact:true}).click();await page.getByText("Lời mời và nhắc lịch",{exact:true}).click();
  await expect(page.getByText("teacher@example.invalid",{exact:true})).toBeVisible();
  await expect(metric("Học viên đủ điều kiện")).toHaveText("4");
  await expect(panel.getByText(/Lời mời được đồng bộ tự động/)).toBeVisible();
  await expect(panel.getByRole("button",{name:"Đồng bộ lời mời",exact:true})).toHaveCount(0);
  await panel.getByText("Tiến độ · 1 chờ · 0 lỗi",{exact:true}).click();
  await expect(metric("Chờ đồng bộ")).toHaveText("1");
  synced=true;
  await panel.getByRole("button",{name:"Tải lại trạng thái lời mời"}).click();
  await expect(panel.locator("li").getByText("Đã đồng bộ")).toBeVisible();
  await expect(metric("Đã đồng bộ")).toHaveText("1");
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await captureReview(page,info,"teacher-course-invitations");
});

test("owned list filtering pagination detail edit inactive retention and responsive layout",async({page},info)=>{
  await open(page);let saved={...course};
  await page.route("**/api/v1/teacher/categories**",r=>r.fulfill({json:{items:[{id:"10",name:"Đang hoạt động",active:true}],page:0,size:100,hasNext:false}}));
  await page.route("**/api/v1/teacher/courses**",route=>{
    const req=route.request(),url=new URL(req.url());expect(req.headers().authorization).toBe("Bearer fixture");
    if(req.method()==="PATCH") {const body=req.postDataJSON();expect(body.categoryId).toBe("9");expect(body.tuition.amount).toBe("9999999999999.99");expect(body.teacherId).toBeUndefined();saved={...saved,...body,category:course.category};return route.fulfill({json:saved});}
    if(url.pathname.endsWith(id))return route.fulfill({json:saved});
    const number=Number(url.searchParams.get("page"));return route.fulfill({json:{items:number||url.searchParams.get("status")==="ARCHIVED"?[]:[saved],page:number,size:20,hasNext:number===0}});
  });
  await teacherPanel(page,"Quản lý khóa học");
  await expect(page.getByText("9.999.999.999.999,99 ₫",{exact:false})).toBeVisible();
  await page.getByRole("button",{name:"Trang sau"}).click();await expect(page.getByText("Không có khóa học trên trang này.")).toBeVisible();
  await page.getByRole("button",{name:"Trang trước"}).click();
  await page.getByLabel("Trạng thái khóa học").selectOption("ARCHIVED");await expect(page.getByText("Không có khóa học trên trang này.")).toBeVisible();
  await page.getByLabel("Trạng thái khóa học").selectOption("DRAFT");
  await page.getByRole("button",{name:"Xem chi tiết"}).click();
  await page.getByRole("button",{name:"Cài đặt",exact:true}).click();await page.getByRole("button",{name:"Chỉnh sửa bản nháp",exact:true}).click();
  await expect(page.getByRole("combobox",{name:"Danh mục",exact:true})).toHaveValue("9");
  await page.getByLabel("Tên khóa học",{exact:true}).fill("Đã đổi tên");
  await page.screenshot({path:info.outputPath("teacher-draft.png"),fullPage:true});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await page.getByRole("button",{name:"Lưu bản nháp"}).click();await expect(page.getByText("Đã lưu bản nháp khóa học.")).toBeVisible();
  await expect(page.getByRole("heading",{name:"Đã đổi tên"})).toBeVisible();
});
test("create with paginated categories and decimal discount",async({page})=>{
  await open(page);let writes=0;
  let saved: object | null=null;
  let finishPost!: () => void;
  const pendingPost=new Promise<void>(resolve=>{ finishPost=resolve; });
  await page.route("**/api/v1/teacher/categories**",route=>{const p=Number(new URL(route.request().url()).searchParams.get("page"));return route.fulfill({json:{items:[{id:p?"11":"10",name:p?"Trang hai":"Trang một",active:true}],page:p,size:100,hasNext:p===0}});});
  await page.route("**/api/v1/teacher/courses",async route=>{
    expect(route.request().method()).toBe("POST");
    writes++;const body=route.request().postDataJSON();expect(body.categoryId).toBe("11");expect(body.maxStudents).toBe(150);expect(body.sessionCount).toBe(200);expect(body.discount.percent).toBe("12.34");
    await pendingPost;
    saved={...course,...body,category:{id:"11",name:"Trang hai",active:true}};
    return route.fulfill({status:201,json:saved});
  });
  await page.route(`**/api/v1/teacher/courses/${id}`,route=>route.fulfill(saved ?
    {json:saved} : {status:404,json:{code:"COURSE_NOT_FOUND"}}));
  await teacherPanel(page,"Quản lý khóa học");await page.getByRole("button",{name:"Tạo khóa học"}).click();await page.getByRole("button",{name:"Thêm danh mục"}).click();
  await page.getByRole("combobox",{name:"Danh mục",exact:true}).selectOption("11");await page.getByLabel("Tên khóa học",{exact:true}).fill("Mới");await page.getByLabel("Mô tả",{exact:true}).fill("Nội dung");
  await page.getByLabel("Ngày bắt đầu dự kiến",{exact:true}).fill("2026-12-01");await page.getByLabel("Số học viên tối đa").fill("150");await page.getByLabel("Số buổi dự kiến").fill("200");
  await page.getByLabel("Giảm giá (%)",{exact:false}).fill("12.34");await page.getByLabel("Bắt đầu giảm giá").fill("2026-11-01T00:00:00Z");await page.getByLabel("Kết thúc giảm giá").fill("2026-11-30T00:00:00Z");
  const submit=page.getByRole("button",{name:"Lưu bản nháp"});
  try {
    await submit.click();
    await expect(submit).toBeDisabled();
  } finally { finishPost(); }
  await expect(page.getByText("Đã lưu bản nháp khóa học.")).toBeVisible();
  await expect(page.getByRole("heading",{name:"Mới",exact:true})).toBeVisible();
  expect(writes).toBe(1);
});
for(const response of [400,409,503,0])test(`mutation ${response} is not retried and uncertain outcomes block writes`,async({page})=>{
  await open(page);let writes=0;
  await page.route("**/api/v1/teacher/categories**",r=>r.fulfill({json:{items:[],page:0,size:100,hasNext:false}}));
  await page.route("**/api/v1/teacher/courses**",route=>{
    if(route.request().method()==="PATCH"){writes++;return response?route.fulfill({status:response,json:{code:response===409?"CATEGORY_INACTIVE":response===400?"INVALID_REQUEST":"COURSE_UNAVAILABLE",message:"Failure"}}):route.abort();}
    return route.fulfill({json:new URL(route.request().url()).pathname.endsWith(id)?course:{items:[course],page:0,size:20,hasNext:false}});
  });
  await teacherPanel(page,"Quản lý khóa học");await page.getByRole("button",{name:"Xem chi tiết"}).click();await page.getByRole("button",{name:"Cài đặt",exact:true}).click();await page.getByRole("button",{name:"Chỉnh sửa bản nháp",exact:true}).click();
  await page.getByRole("button",{name:"Lưu bản nháp"}).click();await expect(page.getByRole("alert").last()).toBeVisible();expect(writes).toBe(1);
  if(response===503||response===0){await expect(page.getByRole("button",{name:"Lưu bản nháp"})).toBeDisabled();await page.getByRole("button",{name:"Kiểm tra lại khóa học"}).click();await expect(page.getByRole("button",{name:"Chỉnh sửa bản nháp",exact:true})).toBeEnabled();}
});
test("published course is read-only and authorization denial clears private content",async({page})=>{
  await open(page);let denied=false;
  await page.route("**/api/v1/teacher/courses**",r=>denied?r.fulfill({status:403,json:{code:"ACCESS_DENIED",message:"Denied"}}):r.fulfill({json:new URL(r.request().url()).pathname.endsWith(id)?{...course,status:"PUBLISHED"}:{items:[course],page:0,size:20,hasNext:false}}));
  await teacherPanel(page,"Quản lý khóa học");await page.getByRole("button",{name:"Xem chi tiết"}).click();await expect(page).toHaveURL(new RegExp(`/teacher/courses/${id}$`));await expect(page.getByRole("heading",{name:course.name,exact:true})).toBeVisible();await expect(page.getByRole("button",{name:"Chỉnh sửa bản nháp",exact:true})).toHaveCount(0);
  denied=true;await teacherPanel(page,"Tổng quan");await teacherPanel(page,"Quản lý khóa học");await expect(page.getByRole("region",{name:"Khóa học của tôi"}).getByRole("alert")).toBeVisible();await expect(page.getByRole("button",{name:"Chỉnh sửa bản nháp",exact:true})).toHaveCount(0);await expect(page.getByRole("heading",{name:course.name})).toHaveCount(0);
});
test("expired authentication removes course workspace without refresh retry",async({page,browser,baseURL})=>{
  const withoutJs=await browser.newContext({javaScriptEnabled:false,baseURL});
  try {
    const preHydration=await withoutJs.newPage();
    await preHydration.goto("/account");
    // Authentication bootstrap renders no credential form until JavaScript is ready.
    await expect(preHydration.locator('input[name="password"]')).toHaveCount(0);
    await expect(preHydration.locator('form')).toHaveCount(0);
    await expect(preHydration).toHaveURL(/\/account$/);
  } finally { await withoutJs.close(); }
  await open(page);let calls=0;
  await page.route("**/api/v1/teacher/courses**",r=>{
    if(new URL(page.url()).pathname!=="/teacher/courses")return r.fallback();
    calls++;return r.fulfill({status:401,json:{code:"AUTHENTICATION_REQUIRED",message:"Denied"}});
  });
  const toggle=page.locator("[data-dashboard-toggle]");
  if(await toggle.isVisible() && await toggle.getAttribute("aria-expanded")==="false")await toggle.click();
  await page.getByRole("navigation",{name:"Điều hướng Dashboard"}).getByRole("link",{name:"Quản lý khóa học"}).click();
  await expect(page.getByRole("heading",{name:"Khóa học của tôi"}).last()).toHaveCount(0);
  await expect(page).toHaveURL(url=>url.pathname==="/login"&&url.searchParams.get("next")==="/teacher/courses");
  await expect(page.getByRole("button",{name:"Đăng nhập",exact:true})).toBeVisible();expect(calls).toBe(1);
  await page.unroute("**/api/v1/teacher/courses**");
  await page.getByLabel("Email",{exact:true}).fill("teacher@example.invalid");
  await page.getByLabel("Mật khẩu",{exact:true}).fill("fixture-password");
  await page.getByRole("button",{name:"Đăng nhập",exact:true}).click();
  await expect(page).toHaveURL(/\/teacher\/courses$/);
});

test("@course-roster Teacher roster reconciles bank evidence, paginates and retries safely",async({page},info)=>{
  await open(page);
  const published={...course,status:"PUBLISHED"};
  let courseReads=0;
  await page.route(url=>url.pathname==="/api/v1/teacher/courses"||url.pathname==="/api/v1/teacher/courses/"+id,r=>{
    if(new URL(r.request().url()).pathname.endsWith(id)){courseReads++;return r.fulfill({json:published});}
    return r.fulfill({json:{items:[published],page:0,size:20,hasNext:false}});
  });
  let failure=0,confirmed=false,writes=0,lateWrites=0;
  const now=Date.now();
  const iso=(offset:number)=>new Date(now+offset).toISOString();
  const pending={id:"33",enrollmentId:"3",status:"PENDING",currency:"VND",finalAmount:"500000",
    bankName:"Ngân hàng minh họa",bankBin:"000123",accountNumber:"00123456",transferReference:"DEMO-33",
    createdAt:iso(-600_000),expiresAt:iso(600_000)};
  const expired={...pending,id:"44",enrollmentId:"4",transferReference:"DEMO-44",expiresAt:iso(-60_000)};
  const courseRoot="/api/v1/teacher/courses/"+id;
  await page.route(url=>url.pathname===courseRoot+"/payments" || url.pathname===courseRoot+"/sessions",r=>{
    expect(r.request().method()).toBe("GET");
    expect(r.request().headers().authorization).toBe("Bearer fixture");
    const url=new URL(r.request().url());
    const items=url.pathname.endsWith("/payments")
      ? [expired,{...pending,status:confirmed?"CONFIRMED":"PENDING"}]
      : [{id:"10",courseId:id,sessionNumber:1,status:"SCHEDULED",scheduledStartAt:iso(86_400_000),scheduledEndAt:iso(91_800_000)}];
    return r.fulfill({json:{page:0,size:Number(url.searchParams.get("size")),hasNext:false,items}});
  });
  let release!:()=>void;
  const responseGate=new Promise<void>(resolve=>{release=resolve;});
  await page.route(url=>url.pathname.startsWith(courseRoot+"/payments/"),async r=>{
    const request=r.request();
    expect(request.method()).toBe("POST");
    expect(request.headers().authorization).toBe("Bearer fixture");
    const pathname=new URL(request.url()).pathname;
    const isLate=pathname===courseRoot+"/payments/44/reconcile-late";
    if(!isLate)expect(pathname).toBe(courseRoot+"/payments/33/confirm-manually");
    const bill=isLate?expired:pending;
    const evidence=request.postDataJSON();
    expect(evidence).toMatchObject({attested:true,bankBin:bill.bankBin,accountNumber:bill.accountNumber,
      transferReference:bill.transferReference,bankTransactionReference:"DEMO-RECEIPT-"+bill.id,currency:"VND",
      transferDescription:"Thanh toán "+bill.transferReference});
    expect(Number(evidence.observedAmount)).toBe(500000);
    expect(Date.parse(evidence.receivedAt)).toBe(Math.floor((now-180_000)/60_000)*60_000);
    if(isLate){
      lateWrites++;
      return r.fulfill({status:409,json:{id:"56",teacherId:"1",paymentId:bill.id,evidence,late:true,
        attemptedAt:iso(0),outcome:"FAILED",failureReason:"MANUAL_RESOLUTION_REQUIRED_NO_CAPACITY",allocated:false,replayOf:null}});
    }
    writes++;
    await responseGate;
    confirmed=true;
    return r.fulfill({json:{id:"55",teacherId:"1",paymentId:pending.id,evidence,late:false,
      attemptedAt:iso(0),outcome:"SUCCESS",failureReason:null,allocated:true,replayOf:null}});
  });
  await page.route("**/teacher/courses/"+id+"/enrollments?*",r=>{
    expect(r.request().headers().authorization).toBe("Bearer fixture");
    expect(r.request().method()).toBe("GET");
    if(failure)return r.fulfill({status:failure,json:{code:"ENROLLMENT_UNAVAILABLE",message:"PRIVATE_FIXTURE_SECRET"}});
    const number=Number(new URL(r.request().url()).searchParams.get("page"));
    return r.fulfill({json:{items:number?[{enrollmentId:"21",studentDisplayName:"Học viên C",studentEmail:"c@example.test",status:"ACTIVE",paymentStatus:"CONFIRMED",attendanceEligible:true}]:[
      {enrollmentId:"1",studentDisplayName:"Học viên A",studentEmail:"an+english@school.example",status:"ACTIVE",paymentStatus:"CONFIRMED",attendanceEligible:true},
      {enrollmentId:"2",studentDisplayName:"Học viên B",studentEmail:"binh@example.test",status:"PENDING",paymentStatus:null,attendanceEligible:false},
      {enrollmentId:"3",studentDisplayName:"Học viên D",studentEmail:"dung@example.test",status:confirmed?"ACTIVE":"PENDING",paymentStatus:confirmed?"CONFIRMED":"PENDING",attendanceEligible:confirmed},
      {enrollmentId:"4",studentDisplayName:"Học viên E",studentEmail:"em@example.test",status:"PENDING",paymentStatus:"PENDING",attendanceEligible:false}],page:number,size:20,hasNext:number===0}});
  });
  await teacherPanel(page,"Quản lý khóa học");
  await page.getByRole("button",{name:"Xem chi tiết",exact:true}).click();
  await page.getByRole("button",{name:"Học viên",exact:true}).click();
  const roster=page.getByRole("region",{name:"Học viên khóa học"});
  await expect(roster.getByRole("listitem").filter({hasText:"Học viên A"})).toContainText("Đã thanh toán");
  await expect(roster.getByText("Được tham gia khóa học",{exact:true})).toBeVisible();
  await expect(roster.getByText("Chưa có thanh toán",{exact:true})).toBeVisible();
  const row=(name:string)=>roster.getByRole("listitem").filter({hasText:name});
  await expect(row("Học viên B").getByText("Chưa đủ điều kiện",{exact:true})).toBeVisible();
  await expect(row("Học viên B").getByRole("button",{name:/đối soát|xác nhận đã nhận tiền/i})).toHaveCount(0);
  await expect(row("Học viên A").getByRole("button",{name:/đối soát|xác nhận đã nhận tiền/i})).toHaveCount(0);
  await expect(row("Học viên A").getByText("an+english@school.example",{exact:true})).toBeVisible();
  await page.context().grantPermissions(["clipboard-read","clipboard-write"]);
  await row("Học viên A").getByRole("button",{name:"Sao chép email của Học viên A"}).click();
  await expect(roster.getByText("Đã sao chép địa chỉ email.",{exact:true})).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toBe("an+english@school.example");
  await expect(roster.getByRole("button",{name:/Từ chối|Chấp nhận ghi danh/})).toHaveCount(0);
  const normal=row("Học viên D").getByRole("button",{name:"Xác nhận đã nhận tiền",exact:true});
  const late=row("Học viên E").getByRole("button",{name:"Đối soát quá hạn",exact:true});
  await expect(normal).toBeEnabled();
  await expect(late).toBeEnabled();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await expect(roster.getByRole("button",{name:"Tải lại học viên"})).toHaveCount(0);
  await captureReview(page,info,"teacher-course-roster");
  await late.click();
  await expect(page.getByRole("dialog")).toContainText("Học viên E");
  await page.getByRole("dialog").getByRole("button",{name:"Quay lại"}).click();
  expect(writes).toBe(0);
  await normal.click();
  const dialog=page.getByRole("dialog");
  await expect(dialog).toContainText("Học viên D");
  await expect(dialog).toContainText(published.name);
  await expect(dialog.locator('button[type="submit"]')).toHaveAccessibleDescription(/kích hoạt ghi danh.*Google Meet/);
  await expect(dialog.getByLabel("Số tiền thực nhận (VND)",{exact:true})).toHaveValue("");
  async function fillEvidence(bill:typeof pending) {
    await dialog.getByLabel("Mã BIN ngân hàng nhận",{exact:true}).fill(bill.bankBin);
    await dialog.getByLabel("Số tài khoản nhận",{exact:true}).fill(bill.accountNumber);
    await dialog.getByLabel("Mã giao dịch ngân hàng",{exact:true}).fill("DEMO-RECEIPT-"+bill.id);
    await dialog.getByLabel("Thời điểm nhận tiền (giờ Việt Nam)",{exact:true}).fill(iso(7*3600_000-180_000).slice(0,16));
    await dialog.getByLabel("Số tiền thực nhận (VND)",{exact:true}).fill(bill.finalAmount);
    await dialog.getByLabel("Nội dung chuyển khoản",{exact:true}).fill("Thanh toán "+bill.transferReference);
    await dialog.getByLabel("Mã thanh toán trong giao dịch",{exact:true}).fill(bill.transferReference);
  }
  await fillEvidence(pending);
  const submit=dialog.locator('button[type="submit"]');
  await expect(submit).toHaveAccessibleName("Xác nhận đã nhận tiền");
  await expect(dialog.getByRole("checkbox")).not.toBeChecked();
  await expect(submit).toBeDisabled();
  expect(writes).toBe(0);
  await dialog.getByRole("checkbox").check();
  const readsBeforeConfirmation=courseReads;
  try {
    await submit.evaluate(button=>{(button as HTMLButtonElement).click();(button as HTMLButtonElement).click();});
    await expect.poll(()=>writes).toBe(1);
    await expect(submit).toBeDisabled();
  } finally {release();}
  await expect(row("Học viên D")).toContainText("Đã thanh toán");
  await expect(row("Học viên D")).toContainText("Được tham gia khóa học");
  await expect.poll(()=>courseReads).toBeGreaterThan(readsBeforeConfirmation);
  await expect(normal).toHaveCount(0);
  expect(writes).toBe(1);
  await late.click();
  await fillEvidence(expired);
  await dialog.getByRole("checkbox").check();
  await submit.click();
  await expect(roster.getByText(/Lớp đã hết chỗ/)).toBeVisible();
  await expect(row("Học viên E")).toContainText("Chưa đủ điều kiện");
  expect(lateWrites).toBe(1);
  await roster.getByRole("button",{name:"Học viên: trang sau"}).click();
  await expect(roster.getByText("Học viên C",{exact:true})).toBeVisible();
  await expect(roster.getByRole("button",{name:"Học viên: trang sau"})).toBeDisabled();
  await roster.getByRole("button",{name:"Học viên: trang trước"}).click();
  await expect(roster.getByText("Học viên A",{exact:true})).toBeVisible();
  for(const status of [403,503]){
    failure=status;
    await page.getByRole("button",{name:"Tổng quan",exact:true}).click();
    await page.getByRole("button",{name:"Học viên",exact:true}).click();
    await expect(roster.getByRole("alert")).toBeVisible();
    await expect(roster.getByText("Học viên A",{exact:true})).toHaveCount(0);
    await expect(page.getByText("PRIVATE_FIXTURE_SECRET",{exact:true})).toHaveCount(0);
    failure=0;
    await roster.getByRole("button",{name:"Thử lại",exact:true}).click();
    await expect(roster.getByText("Học viên A",{exact:true})).toBeVisible();
  }
});
