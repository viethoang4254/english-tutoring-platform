import {test,expect,type Page} from "@playwright/test";
import {captureReview} from "../support/ui-review";
async function login(page:Page){
 await page.route("**/api/v1/**",r=>{const p=new URL(r.request().url()).pathname;
  if(p.endsWith("/csrf"))return r.fulfill({json:{token:"admin-csrf"}});
  if(p.endsWith("/login"))return r.fulfill({json:{accessToken:"admin-token",tokenType:"Bearer"}});
  if(p.endsWith("/users/me"))return r.fulfill({json:{id:"1",role:"ADMIN",emailVerified:true}});
  return r.fulfill({status:404,json:{code:"NOT_FOUND"}});
 });
 await page.goto("/login");await page.getByLabel("Email",{exact:true}).fill("admin@example.invalid");await page.getByLabel("Mật khẩu",{exact:true}).fill("fixture-password");await page.getByRole("button",{name:"Đăng nhập",exact:true}).click();await expect(page).toHaveURL(/\/admin\/dashboard$/);
}
async function navigate(page:Page,name:string){await expect(page.getByRole("heading",{level:1})).toBeVisible();const toggle=page.locator("[data-dashboard-toggle]");if(await toggle.isVisible())await toggle.click();await page.getByRole("link",{name,exact:true}).click();}
test("@admin-management User directory filters, pages and confirms lock/unlock",async({page},info)=>{
 await login(page);let locked=false,fail=false,writes=0,deleted=false,conflict=true,created=0,fullName="Học viên kiểm thử";
 const user=()=>({id:"2",fullName,email:"student@example.invalid",role:"STUDENT",emailVerified:false,locked});
 await page.route("**/admin/users**",r=>{const u=new URL(r.request().url());expect(r.request().headers().authorization).toBe("Bearer admin-token");
  if(r.request().method()==="POST"){expect(r.request().headers()["x-xsrf-token"]).toBe("admin-csrf");expect(r.request().postDataJSON().role).toBe("STUDENT");created++;return r.fulfill({status:201,json:{verificationRequired:false}});}
  if(r.request().method()==="DELETE"){expect(r.request().headers()["x-xsrf-token"]).toBe("admin-csrf");if(conflict)return r.fulfill({status:409,json:{code:"USER_DEPENDENCIES_EXIST",message:"PRIVATE"}});deleted=true;return r.fulfill({status:204});}
  if(u.pathname.endsWith("/profile")){expect(r.request().headers()["x-xsrf-token"]).toBe("admin-csrf");expect(Object.keys(r.request().postDataJSON())).toEqual(["fullName"]);fullName=r.request().postDataJSON().fullName;return r.fulfill({json:user()});}
  if(r.request().method()==="PATCH"){expect(r.request().headers()["x-xsrf-token"]).toBe("admin-csrf");writes++;locked=r.request().postDataJSON().locked;return r.fulfill({json:user()});}
  if(u.pathname.endsWith("/2"))return r.fulfill({json:user()});
  if(fail)return r.fulfill({status:503,json:{code:"UNAVAILABLE",message:"PRIVATE"}});
  const p=Number(u.searchParams.get("page"));return r.fulfill({json:{items:p||deleted?[]:[user()],page:p,size:20,hasNext:p===0&&!deleted}});
 });
 await navigate(page,"Quản lý người dùng");const panel=page.getByRole("region",{name:"Danh sách người dùng",exact:true});
 await expect(panel.getByText("student@example.invalid",{exact:true})).toBeVisible();
 const caption=panel.locator("caption");
 const headingBox=await caption.boundingBox();
 expect(headingBox).not.toBeNull();
 expect(headingBox!.width).toBeGreaterThan(200);
 expect(headingBox!.height).toBeLessThan(80);
 for(const name of ["Vai tr\u00f2","Tr\u1ea1ng th\u00e1i t\u00e0i kho\u1ea3n"]){
  const control=panel.getByRole("combobox",{name,exact:true});
  const box=await control.boundingBox();expect(box!.width).toBeGreaterThan(100);expect(box!.height).toBeGreaterThanOrEqual(44);
 }
 if(info.project.name==="desktop"){
  const email=panel.getByText("student@example.invalid",{exact:true});
  expect(await email.evaluate(e=>{const range=document.createRange();range.selectNodeContents(e);return range.getClientRects().length;})).toBe(1);
 }
 await captureReview(page,info,"admin-users");expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await panel.getByRole("button",{name:"Chi tiết",exact:true}).click();await expect(page.getByRole("region",{name:"Chi tiết người dùng"})).toContainText("Email chưa xác minh");await page.getByRole("button",{name:"Đóng chi tiết"}).click();
 for(const name of ["Khóa","Mở khóa"]){await panel.getByRole("button",{name,exact:true}).click();expect(writes).toBe(name==="Khóa"?0:1);await panel.getByRole("button",{name:"Xác nhận",exact:true}).click();await expect(panel.getByText(name==="Khóa"?"Đã khóa tài khoản.":"Đã mở khóa tài khoản.",{exact:true})).toBeVisible();}
 expect(writes).toBe(2);
 await expect(panel.getByRole("status").filter({hasText:"Đã mở khóa tài khoản."})).toBeVisible();
 await expect(panel.getByText("Đã mở khóa tài khoản.",{exact:true})).toHaveCount(0,{timeout:8000});
 await panel.getByRole("button",{name:"Thêm người dùng",exact:true}).click();const create=page.getByRole("dialog",{name:"Thêm người dùng"});
 await expect(create.getByRole("option",{name:"ADMIN",exact:true})).toHaveCount(0);
 await create.getByLabel("Họ và tên",{exact:true}).fill("Người dùng mới");await create.getByLabel("Email",{exact:true}).fill("new@example.invalid");await create.getByLabel("Tên người dùng",{exact:true}).fill("Student_new");await create.getByLabel("Số điện thoại",{exact:true}).fill("0912345678");await create.getByLabel("Mật khẩu",{exact:true}).fill("fixture-password");await create.getByLabel("Xác nhận mật khẩu",{exact:true}).fill("fixture-password");await create.getByRole("button",{name:"Tạo tài khoản",exact:true}).click();await expect(create).toHaveCount(0);expect(created).toBe(1);
 await panel.getByRole("button",{name:"Chỉnh sửa",exact:true}).click();const edit=page.getByRole("dialog",{name:"Chỉnh sửa người dùng"});await edit.getByLabel("Họ và tên").fill("Tên đã cập nhật");await edit.getByRole("button",{name:"Lưu thay đổi"}).click();await expect(edit).toHaveCount(0);
 const saved=page.getByRole("dialog",{name:"Chi tiết người dùng"});await expect(saved.getByRole("heading",{name:"Tên đã cập nhật",exact:true})).toBeVisible();await saved.getByRole("button",{name:"Đóng chi tiết"}).click();await expect(panel.getByText("Tên đã cập nhật",{exact:true})).toBeVisible();

 await panel.getByLabel("Tìm theo tên hoặc email").fill("student");
 await panel.getByRole("combobox",{name:"Vai trò",exact:true}).selectOption("STUDENT");
 await panel.getByRole("combobox",{name:"Trạng thái tài khoản",exact:true}).selectOption("false");
 const filtered=page.waitForRequest(r=>r.url().includes("/admin/users?")&&new URL(r.url()).searchParams.get("search")==="student");await panel.getByRole("button",{name:"Tìm kiếm",exact:true}).click();const url=new URL((await filtered).url());expect(url.searchParams.get("role")).toBe("STUDENT");expect(url.searchParams.get("locked")).toBe("false");
 await panel.getByRole("button",{name:"Trang sau",exact:true}).click();await expect(panel.getByText("Không tìm thấy người dùng.")).toBeVisible();
 await expect(page).toHaveURL(/section=users&page=1&search=student&role=STUDENT&locked=false/);
 await page.goBack();await expect(panel.getByText("Trang 1",{exact:true})).toBeVisible();
 await expect(panel.getByLabel("Tìm theo tên hoặc email")).toHaveValue("student");
 await expect(panel.getByRole("combobox",{name:"Trạng thái tài khoản",exact:true})).toHaveValue("false");
 await page.goBack();await expect(panel.getByLabel("Tìm theo tên hoặc email")).toHaveValue("");
 await expect(panel.getByRole("combobox",{name:"Vai trò",exact:true})).toHaveValue("");
 await page.goForward();await page.goForward();await expect(panel.getByText("Trang 2",{exact:true})).toBeVisible();
 fail=true;await panel.getByRole("button",{name:"Tải lại người dùng"}).click();await expect(panel.getByRole("alert")).toBeVisible();await expect(page.getByText("PRIVATE",{exact:true})).toHaveCount(0);
 fail=false;await panel.getByRole("button",{name:"Tải lại người dùng"}).click();await expect(panel.getByText("Không tìm thấy người dùng.")).toBeVisible();
 await panel.getByRole("button",{name:"Trang trước",exact:true}).click();await expect(panel.getByText("Tên đã cập nhật",{exact:true})).toBeVisible();
 await panel.getByRole("button",{name:"Xóa vĩnh viễn",exact:true}).click();const remove=page.getByRole("dialog",{name:"Xóa vĩnh viễn người dùng"});expect(deleted).toBe(false);await remove.getByRole("button",{name:"Xác nhận xóa vĩnh viễn"}).click();await expect(remove.getByRole("alert")).toContainText("không thể xóa");expect(deleted).toBe(false);conflict=false;await remove.getByRole("button",{name:"Xác nhận xóa vĩnh viễn"}).click();await expect(remove).toHaveCount(0);await expect(panel.getByText("Không tìm thấy người dùng.")).toBeVisible();expect(deleted).toBe(true);
});
for (const role of ["STUDENT","TEACHER"]) test(`@admin-profile-review ${role} cannot open Admin profile details or editing`,async({page})=>{
 let adminRequests=0,identityReads=0;
 await page.addInitScript(()=>localStorage.setItem("remember-login","1"));
 await page.route("**/api/v1/**",route=>{
   const path=new URL(route.request().url()).pathname;
   if(path==="/api/v1/auth/csrf")return route.fulfill({json:{token:"fixture-csrf"}});
   if(path==="/api/v1/auth/refresh")return route.fulfill({json:{accessToken:"fixture-non-admin",tokenType:"Bearer"}});
   if(path==="/api/v1/users/me"){identityReads++;return route.fulfill({json:{id:"940",role,emailVerified:true}});}
   if(path.startsWith("/api/v1/admin/"))adminRequests++;
   return route.fulfill({status:403,json:{code:"ACCESS_DENIED"}});
 });
 await page.goto("/admin/dashboard?section=users");
 await expect(page.getByRole("heading",{name:"Không có quyền truy cập"})).toBeVisible();
 expect(identityReads).toBeGreaterThan(0);expect(adminRequests).toBe(0);
 await expect(page.getByRole("region",{name:"Danh sách người dùng"})).toHaveCount(0);
 await expect(page.getByRole("button",{name:"Chỉnh sửa",exact:true})).toHaveCount(0);
 await expect(page.getByRole("dialog")).toHaveCount(0);
});
test("@admin-profile-review registered fields, edit validation, cancel and confirmed save",async({page},info)=>{
 await login(page);
 const account={id:"940",fullName:"Gia sư minh họa",email:"giasu@example.invalid",role:"TEACHER",emailVerified:true,locked:false};
 const profile={username:"giasu_demo",phone:"0900000000",pendingEmail:null as string|null,address:null,dateOfBirth:"1997-03-05",createdAt:"2026-07-10T10:00:00Z",updatedAt:"2026-07-11T10:00:00Z",teacherProfile:{specialization:"Giao tiếp tiếng Anh",teachingExperience:"Ba năm giảng dạy",introduction:"Hồ sơ minh họa cho bản xem trước."}};
 const changes={fullName:"Gia sư đã cập nhật",email:"gia.sumoi@example.invalid",phone:"0912345678"};
 let attempts=0,reads=0,reply=400;
 await page.route("**/admin/users**",async route=>{
   const request=route.request(),path=new URL(request.url()).pathname;
   expect(request.headers().authorization).toBe("Bearer admin-token");
   if(request.method()==="GET"&&path==="/api/v1/admin/users")return route.fulfill({json:{items:[account],page:0,size:20,hasNext:false}});
   if(request.method()==="GET"&&path==="/api/v1/admin/users/940"){
     reads++;
     return route.fulfill({json:{...account,...profile}});
   }
   expect(path).toBe("/api/v1/admin/users/940/profile");
   expect(request.method()).toBe("PATCH");
   expect(request.headers()["x-xsrf-token"]).toBe("admin-csrf");
   const resend=profile.pendingEmail!==null;
   expect(request.postDataJSON()).toEqual(resend?{email:changes.email}:changes);attempts++;
   if(reply!==200)return route.fulfill({status:reply,json:{code:reply===409?"EMAIL_ALREADY_IN_USE":reply===400?"INVALID_REQUEST":reply===429?"VERIFICATION_RATE_LIMITED":resend?"VERIFICATION_DELIVERY_UNAVAILABLE":"UNAVAILABLE",message:"PRIVATE_FIXTURE_DETAIL"}});
   account.fullName=changes.fullName;profile.phone="+84912345678";profile.pendingEmail=changes.email;profile.updatedAt="2026-08-15T10:00:00Z";
   return route.fulfill({json:{...account,...profile}});
 });
 await navigate(page,"Quản lý người dùng");
 const directory=page.getByRole("region",{name:"Danh sách người dùng"});
 await directory.getByRole("button",{name:"Chi tiết",exact:true}).click();
 const detail=page.getByRole("dialog",{name:"Chi tiết người dùng",exact:true});
 await expect(detail.getByRole("heading",{name:account.fullName,exact:true})).toBeVisible();
 for(const text of [account.email,profile.username,profile.phone,"Gia sư","Hoạt động","Email đã xác minh","10/07/2026","05/03/1997","Chưa cung cấp",profile.teacherProfile.specialization,profile.teacherProfile.introduction,profile.teacherProfile.teachingExperience]){
   await expect(detail).toContainText(text);
 }
 const fits=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth && [...document.querySelectorAll("dialog[open]")].every(el=>el.scrollWidth<=el.clientWidth+1));
 expect(await fits()).toBe(true);
 await captureReview(page,info,"admin-user-detail-fixture");
 const edit=page.getByRole("dialog",{name:"Chỉnh sửa người dùng",exact:true});
 const field=edit.getByRole("textbox",{name:"Họ và tên",exact:true});
 const email=edit.getByRole("textbox",{name:"Email",exact:true});
 const phone=edit.getByRole("textbox",{name:"Số điện thoại",exact:true});
 const save=edit.getByRole("button",{name:"Lưu thay đổi",exact:true});
 async function startEditing(){
   await detail.getByRole("button",{name:"Chỉnh sửa",exact:true}).click();
   await expect(field).toHaveValue(account.fullName);await expect(email).toHaveValue(account.email);await expect(phone).toHaveValue(profile.phone);
 }
 async function fillChanges(){await field.fill(changes.fullName);await email.fill(changes.email.toUpperCase());await phone.fill(changes.phone);}
 await startEditing();
 await expect(edit.getByRole("textbox")).toHaveCount(3);
 expect(await fits()).toBe(true);await captureReview(page,info,"admin-user-edit-fixture");
 await field.fill("   ");await save.click();await expect(edit.getByRole("alert")).toContainText("Nhập họ và tên");
 await field.fill(changes.fullName);await email.fill("khong-hop-le");await save.click();await expect(edit.getByRole("alert")).toContainText("địa chỉ email hợp lệ");
 await email.fill(changes.email);await phone.fill("123");await save.click();await expect(edit.getByRole("alert")).toContainText("Số điện thoại không hợp lệ");
 await field.fill("Bản nháp");await edit.getByRole("button",{name:"Hủy",exact:true}).click();
 await expect(detail.getByRole("heading",{name:account.fullName,exact:true})).toBeVisible();expect(attempts).toBe(0);
 await startEditing();await fillChanges();await save.click();
 await expect(edit.getByRole("alert")).toBeVisible();await expect(edit).not.toContainText("PRIVATE_FIXTURE_DETAIL");await expect(field).toHaveValue("Gia sư đã cập nhật");expect(attempts).toBe(1);
 reply=409;await save.click();await expect(edit.getByRole("alert")).toContainText("đang được dùng");await expect(phone).toHaveValue(changes.phone);
 reply=503;await save.click();await expect(field).toBeDisabled();await expect(save).toHaveCount(0);
 const readsBeforeRecovery=reads;await edit.getByRole("button",{name:"Tải lại hồ sơ",exact:true}).click();
 await expect(detail.getByRole("heading",{name:account.fullName,exact:true})).toBeVisible();expect(reads).toBe(readsBeforeRecovery+1);
 reply=200;await startEditing();await fillChanges();const readsBeforeSave=reads;await save.click();
 await expect(detail.getByRole("status").filter({hasText:"Địa chỉ mới đang chờ xác minh."})).toBeVisible();
 await expect(detail.getByRole("heading",{name:changes.fullName,exact:true})).toBeVisible();await expect(detail).toContainText("15/08/2026");expect(reads).toBe(readsBeforeSave+1);expect(attempts).toBe(4);
 await expect(detail.getByText(account.email,{exact:true})).toBeVisible();await expect(detail.getByText(changes.email,{exact:true})).toBeVisible();
 await expect(detail).toContainText("+84912345678");await expect(detail).toContainText("Email chờ xác minh");await expect(detail).toContainText("Email đã xác minh");
 await captureReview(page,info,"admin-user-pending-email-fixture");
 await startEditing();await save.click();await expect(edit).toHaveCount(0);expect(attempts).toBe(4);
 const resend=detail.getByRole("button",{name:"Gửi lại mã xác minh",exact:true});
 reply=429;await resend.click();await expect(detail.getByRole("alert")).toContainText("60 giây");
 reply=503;await resend.click();await expect(detail.getByRole("alert")).toContainText("chưa gửi được mã");await expect(resend).toBeVisible();
 await detail.getByRole("button",{name:"Đóng chi tiết",exact:true}).click();await expect(directory.getByText(account.fullName,{exact:true})).toBeVisible();
});
test("@admin-management Teacher history and applicant details",async({page},info)=>{
 await login(page);
 await page.route("**/admin/teacher-applications**",r=>{const u=new URL(r.request().url()),status=u.searchParams.get("status")??"PENDING";return r.fulfill({json:u.pathname.endsWith("/2")?{id:"2",teacherId:"3",status:"APPROVED",specialization:"Tiếng Anh",teachingExperience:"3 năm",introduction:"Gia sư kiểm thử",submittedAt:"2026-01-01T00:00:00Z",reviewedBy:"1",reviewedAt:"2026-01-02T00:00:00Z",rejectionReason:null}:{items:status==="REJECTED"?[]:[{id:"2",teacherId:"3",status,submittedAt:"2026-01-01T00:00:00Z"}],page:0,size:20,hasNext:false}});});
 await page.route("**/admin/users/3",r=>r.fulfill({json:{id:"3",fullName:"Gia sư kiểm thử",email:"teacher@example.invalid",role:"TEACHER",locked:false,emailVerified:false}}));
 await navigate(page,"Xét duyệt gia sư");await expect(page.getByRole("button",{name:"Xem hồ sơ 2",exact:true})).toBeVisible();await page.getByRole("button",{name:"Đã duyệt",exact:true}).click();await page.getByRole("button",{name:"Xem hồ sơ 2",exact:true}).click();
 const modal=page.getByRole("dialog",{name:"Chi tiết hồ sơ gia sư"});
 await expect(modal.getByRole("heading",{name:"Gia sư kiểm thử",exact:true})).toBeVisible();
 await expect(modal.getByText(/teacher@example.invalid/)).toHaveCount(0);
 await modal.locator("footer").getByRole("button",{name:"Xem tài khoản ứng viên"}).click();
 await expect(modal.getByText(/teacher@example.invalid/)).toBeVisible();
 await expect(modal.getByRole("button",{name:"Phê duyệt hồ sơ",exact:true})).toHaveCount(0);
 await expect(modal.getByRole("region",{name:"Thông tin gia sư"})).toContainText("01/01/2026");
 await expect(modal.getByRole("region",{name:"Chuyên môn và kinh nghiệm giảng dạy"})).toContainText("3 năm");
 await expect(modal.getByRole("region",{name:"Giới thiệu bản thân"})).toContainText("Gia sư kiểm thử");
 const review=modal.getByRole("region",{name:"Thông tin xét duyệt"});
 await expect(review).toContainText("02/01/2026");
 await review.scrollIntoViewIfNeeded();
 await expect(modal.locator("footer").getByRole("button",{name:"Xem tài khoản ứng viên"})).toBeInViewport();
 await expect(modal.getByRole("button",{name:"Đóng chi tiết"})).toBeInViewport();
 await expect(page.locator('button[aria-label="Xem hồ sơ 2"]')).toBeVisible();
 expect(await modal.evaluate(e=>e.scrollWidth<=e.clientWidth)).toBe(true);
 await captureReview(page,info,"admin-teacher-history");expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.keyboard.press("Escape");await expect(modal).toHaveCount(0);
 await expect(page.getByRole("button",{name:"Xem hồ sơ 2",exact:true})).toBeFocused();
 await expect(page.getByRole("button",{name:"Đã duyệt",exact:true})).toHaveAttribute("aria-pressed","true");
 await page.getByRole("button",{name:"Đã từ chối",exact:true}).click();await expect(page.getByText("Không có hồ sơ trên trang này.")).toBeVisible();
});


test("@admin-management Bank approval loads pending and masked history",async({page},info)=>{
 await login(page);let decision="PENDING",writes=0;
 const account=()=>({id:"9",bankName:"Ngân hàng kiểm thử",holderName:"Gia sư kiểm thử",accountNumber:"****5678",reviewStatus:decision,selectionStatus:decision==="APPROVED"?"ACTIVE":"INACTIVE",hasQrImage:false,createdAt:"2026-01-01T00:00:00Z"});
 await page.route("**/admin/payment-accounts**",r=>{const u=new URL(r.request().url());
 if(r.request().method()==="POST"){expect(r.request().headers()["x-xsrf-token"]).toBe("admin-csrf");writes++;decision="APPROVED";return r.fulfill({status:204});}
 if(u.pathname.endsWith("/9"))return r.fulfill({json:{teacherId:"3",account:account(),reviewedBy:decision==="APPROVED"?"1":null,reviewedAt:decision==="APPROVED"?"2026-01-02T00:00:00Z":null,rejectionReason:null}});
 const status=u.searchParams.get("status")??"PENDING";return r.fulfill({json:{items:status===decision?[{...account(),teacherId:"3",submittedAt:"2026-01-01T00:00:00Z"}]:[],page:0,size:20,hasNext:false}});
 });
 await navigate(page,"Xét duyệt tài khoản nhận tiền");await expect(page.getByText("Gia sư kiểm thử · ****5678",{exact:true})).toBeVisible();await expect(page.getByText("0012345678")).toHaveCount(0);
 await captureReview(page,info,"admin-bank-approval");expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.getByRole("link",{name:"Xem hồ sơ 9"}).click();await page.getByRole("button",{name:"Phê duyệt",exact:true}).click();expect(writes).toBe(0);await page.getByRole("button",{name:"Xác nhận phê duyệt",exact:true}).click();await expect(page.getByText("Đã ghi nhận quyết định xét duyệt.")).toBeVisible();expect(writes).toBe(1);await expect(page.getByRole("button",{name:"Phê duyệt",exact:true})).toHaveCount(0);
 const modal=page.getByRole("dialog",{name:"Chi tiết tài khoản nhận tiền"});
 await expect(modal.getByRole("region",{name:"Tài khoản nhận tiền",exact:true})).toContainText("****5678");
 await modal.getByRole("button",{name:"Đóng chi tiết"}).click();await expect(page.getByText("Không có hồ sơ chờ trên trang này.")).toBeVisible();await page.getByRole("button",{name:"Đã duyệt",exact:true}).click();await expect(page.getByRole("link",{name:"Xem hồ sơ 9"})).toBeVisible();
 await page.getByRole("link",{name:"Xem hồ sơ 9"}).click();
 await expect(modal.getByRole("region",{name:"Lịch sử xét duyệt"})).toBeVisible();
 await expect(modal.getByRole("heading",{name:"Ngân hàng kiểm thử",exact:true})).toBeVisible();
 await expect(modal.getByRole("region",{name:"Thông tin gia sư"})).toContainText("#3");
 await expect(modal.getByRole("button",{name:"Phê duyệt",exact:true})).toHaveCount(0);
 await page.keyboard.press("Escape");await expect(modal).toHaveCount(0);
 await expect(page.getByRole("button",{name:"Đã duyệt",exact:true})).toHaveAttribute("aria-pressed","true");
 await page.getByRole("button",{name:"Đã từ chối",exact:true}).click();await expect(page.getByText("Không có hồ sơ trên trang này.")).toBeVisible();
});

test("@admin-management Bank resubmission appears in pending reviews and preserves the first decision", async ({page}, info) => {
  await login(page);
  const reason = "Ảnh QR chưa đọc được tên chủ tài khoản.";
  const submittedAt = "2026-11-19T09:00:00Z";
  const reviewedAt = "2026-11-19T09:30:00Z";
  let rejected = false, resubmitted = false, decisions = 0;
  const item = (id: string, status: string) => ({
    id, teacherId: "820", bankName: "Ngân hàng minh họa", holderName: "Gia sư minh họa",
    accountNumber: "****0001", submittedAt, status,
  });
  await page.route("**/admin/payment-accounts**", route => {
    const request = route.request(), url = new URL(request.url());
    expect(request.headers().authorization).toBe("Bearer admin-token");
    if (request.method() === "POST") {
      expect(url.pathname).toBe("/api/v1/admin/payment-accounts/81/reject");
      expect(request.headers()["x-xsrf-token"]).toBe("admin-csrf");
      expect(request.postDataJSON()).toEqual({reason});
      decisions++;
      rejected = true;
      return route.fulfill({status:204});
    }
    expect(request.method()).toBe("GET");
    const attempts = [item("81", rejected ? "REJECTED" : "PENDING")];
    if (resubmitted) attempts.push(item("82", "PENDING"));
    const attempt = attempts.find(a => url.pathname.endsWith("/" + a.id));
    if (attempt) {
      const reviewed = attempt.status === "REJECTED";
      return route.fulfill({json: {teacherId: attempt.teacherId,
        account: {...attempt, createdAt: submittedAt, reviewStatus: attempt.status, selectionStatus: "INACTIVE", hasQrImage: false},
        reviewedBy: reviewed ? "1" : null, reviewedAt: reviewed ? reviewedAt : null, rejectionReason: reviewed ? reason : null,
      }});
    }
    const status = url.searchParams.get("status") ?? "PENDING";
    return route.fulfill({json: {items: attempts.filter(a => a.status === status), page: 0, size: 20, hasNext: false}});
  });
  await navigate(page,"Xét duyệt tài khoản nhận tiền");
  await page.getByRole("link",{name:"Xem hồ sơ 81",exact:true}).click();
  await page.getByRole("button",{name:"Từ chối",exact:true}).click();
  await page.getByLabel("Lý do từ chối").fill(reason);
  await page.getByRole("button",{name:"Xác nhận từ chối",exact:true}).click();
  const history = page.getByRole("region",{name:"Lịch sử xét duyệt"});
  const decision = history.getByText(reason,{exact:true});
  await expect(decision).toBeVisible();
  await expect(history).toContainText("Quản trị viên #1");
  await expect(page.getByRole("button",{name:"Phê duyệt",exact:true})).toHaveCount(0);

  // The Teacher's corrected application arrives as its own row in this isolated fixture.
  resubmitted = true;
  await page.getByRole("button",{name:"Đóng chi tiết",exact:true}).click();
  const replacement = page.getByRole("link",{name:"Xem hồ sơ 82",exact:true});
  await expect(replacement).toBeVisible();
  await expect(page.getByRole("link",{name:"Xem hồ sơ 81",exact:true})).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await captureReview(page,info,"admin-bank-resubmitted-fixture");
  await replacement.click();
  await expect(page.getByRole("button",{name:"Phê duyệt",exact:true})).toBeVisible();
  await expect(page.getByRole("button",{name:"Từ chối",exact:true})).toBeVisible();
  await expect(decision).toHaveCount(0);
  await page.getByRole("button",{name:"Đóng chi tiết",exact:true}).click();
  await page.getByRole("button",{name:"Đã từ chối",exact:true}).click();
  await page.getByRole("link",{name:"Xem hồ sơ 81",exact:true}).click();
  await expect(decision).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await captureReview(page,info,"admin-bank-rejection-history-fixture");
  expect(decisions).toBe(1);
});
