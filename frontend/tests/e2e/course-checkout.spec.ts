import {expect,test} from "@playwright/test";
import {join} from "node:path";
import {captureReview} from "../support/ui-review";
import {setupCheckout,signInCheckout,confirm,enrollmentId,quote,payment,checkoutPath} from "../support/course-checkout";

test("@checkout-review confirmation, protected VietQR and confirmed state",async({page},info)=>{
  await page.clock.install({time:new Date(quote.calculatedAt)});
  const fixture=await setupCheckout(page);await signInCheckout(page);
  await expect(confirm(page)).toBeEnabled();
  for(const text of [quote.course.name,"Giao tiếp","Gia sư An","08/01/2030","Giờ Việt Nam (UTC+7)","Thứ Ba · 19:00–20:30","2.000.000 ₫","10%","1.800.000 ₫"])
    await expect(page.getByText(text,{exact:true})).toBeVisible();
  expect(fixture.calls.filter(c=>c.endsWith("/enrollment")||c.endsWith("/payments"))).toEqual([]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await captureReview(page,info,"enrollment-confirmation");
  const errors:string[]=[];
  page.on("pageerror",error=>errors.push(error.name));
  page.on("console",entry=>{if(entry.type()==="error")errors.push(entry.text());});
  page.on("response",response=>{if(response.status()>=400)errors.push(`${response.status()} ${new URL(response.url()).pathname}`);});
  page.on("requestfailed",request=>{
    if(request.failure()?.errorText!=="net::ERR_ABORTED")errors.push(new URL(request.url()).pathname);
  });
  await confirm(page).click();await expect(page).toHaveURL(`/student/enrollments?id=${enrollmentId}`);
  await expect(page.getByText(`Nội dung chuyển khoản: ${payment.transferReference}`,{exact:true})).toBeVisible();
  expect(fixture.calls.filter(call=>call.endsWith("/payments/latest"))).toHaveLength(1);
  await expect(page.getByText(/Hết hạn thanh toán:/)).toContainText("07:15");
  await page.getByRole("button",{name:"VietQR thanh toán khóa học",exact:true}).click();
  const qr=page.getByRole("img",{name:"VietQR thanh toán khóa học",exact:true});await expect(qr).toBeVisible();
  await expect.poll(()=>qr.evaluate(el=>[(el as HTMLImageElement).naturalWidth,(el as HTMLImageElement).naturalHeight])).toEqual([232,232]);
  const qrBox=await qr.boundingBox();
  expect(qrBox!.width).toBeGreaterThanOrEqual(240);
  expect(qrBox!.width).toBeLessThanOrEqual(280);
  expect(Math.abs(qrBox!.width-qrBox!.height)).toBeLessThan(1);
  await expect(page.getByRole("button",{name:"Mở khóa học",exact:true})).toHaveCount(0);
  await expect(page.locator('a[href*="meet.google"]')).toHaveCount(0);
  const copied:string[]=[];await page.exposeFunction("recordCopied",(value:string)=>copied.push(value));
  await page.evaluate(()=>Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:(value:string)=>(window as unknown as {recordCopied:(s:string)=>Promise<void>}).recordCopied(value)}}));
  for(const label of ["Sao chép số tài khoản","Sao chép số tiền","Sao chép nội dung"])await page.getByRole("button",{name:label,exact:true}).click();
  await expect.poll(()=>copied).toEqual([payment.accountNumber,payment.finalAmount,payment.transferReference]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await expect(page.getByRole("heading",{name:quote.course.name,exact:true})).toBeVisible();
  await captureReview(page,info,"vietqr-payment");
  if(process.env.TASK009_UI_IMAGES)await page.getByRole("region",{name:"Thanh toán khóa học",exact:true}).screenshot({
    path:join(process.env.TASK009_UI_IMAGES,`vietqr-panel-fixture-${info.project.name}.png`),animations:"disabled",
  });
  let releaseEnrollment!:()=>void, enrollmentReads=0;
  const gate=new Promise<void>(resolve=>{releaseEnrollment=resolve;});
  await page.route(`**/api/v1/student/enrollments/${enrollmentId}`,async route=>{
    expect(route.request().method()).toBe("GET");
    expect(route.request().headers().authorization).toBe("Bearer fixture-token");
    enrollmentReads++;
    await gate;
    return route.fallback();
  });
  fixture.confirmPayment();
  try {
    await expect.poll(()=>enrollmentReads,{timeout:15_000}).toBe(1);
    await expect(page.getByText("Đã xác nhận",{exact:true})).toBeVisible();
    await expect(qr).toHaveCount(0);
    await expect(page.getByRole("timer")).toHaveCount(0);
    await expect(page.getByText("Đang chờ xác nhận thanh toán",{exact:true})).toHaveCount(0);
    await expect(page.getByRole("button",{name:"Mở khóa học",exact:true})).toHaveCount(0);
  } finally {releaseEnrollment();}
  await expect(page.getByText("Thanh toán đã được xác nhận. Đăng ký đang hoạt động.")).toBeVisible({timeout:15_000});
  await expect(page.getByText("Đang chờ xác nhận thanh toán",{exact:true})).toHaveCount(0);
  await expect(page.getByRole("timer")).toHaveCount(0);
  await expect(qr).toHaveCount(0);await expect(page.getByRole("button",{name:"Mở khóa học",exact:true})).toBeVisible();
  await captureReview(page,info,"payment-confirmed");
  const statusReads=()=>fixture.calls.filter(call=>call==="GET /api/v1/student/payments/7"||call.endsWith("/payments/latest")).length;
  const readsAfterConfirmation=statusReads();
  await page.clock.fastForward(60_000);
  expect(statusReads()).toBe(readsAfterConfirmation);
  expect(enrollmentReads).toBe(1);
  expect(fixture.calls.filter(call=>call.endsWith("/qr-image"))).toHaveLength(1);
  expect(fixture.calls.filter(call=>call.startsWith("POST ")&&call.endsWith("/payments"))).toHaveLength(1);
  expect(fixture.calls.filter(c=>c.endsWith("/activate")||c.includes("confirm-manually"))).toEqual([]);
  expect(errors).toEqual([]);
});
test("changed price requires acknowledgment before any transfer instruction",async({page})=>{
  const {calls}=await setupCheckout(page,{priceChanged:true});await signInCheckout(page);await confirm(page).click();
  const alert=page.getByRole("region",{name:"Xác nhận đăng ký",exact:true}).getByRole("alert");
  await expect(alert).toContainText("Học phí đã thay đổi.");await expect(alert).toContainText("1.900.000 ₫");
  await expect(page).toHaveURL(checkoutPath);await expect(page.getByRole("img",{name:"VietQR thanh toán khóa học"})).toHaveCount(0);
  expect(calls.some(c=>c.includes("qr-image"))).toBe(false);
  await page.getByRole("button",{name:"Tôi đồng ý với số tiền mới"}).click();
  await expect(page).toHaveURL(`/student/enrollments?id=${enrollmentId}`);await expect(page.getByText("Số tiền: 1.900.000 ₫",{exact:true})).toBeVisible();
});
test("existing pending payment recovers the same payment identifier",async({page})=>{
  await page.clock.install({time:new Date(quote.calculatedAt)});
  const {calls}=await setupCheckout(page,{existingPayment:true});await signInCheckout(page);await expect(page.getByText("Đăng ký hiện tại:",{exact:false})).toContainText("Chờ thanh toán");
  await confirm(page).click();await expect(page).toHaveURL(`/student/enrollments?id=${enrollmentId}`);
  await expect(page.getByText(`Nội dung chuyển khoản: ${payment.transferReference}`,{exact:true})).toBeVisible();
  expect(calls.filter(c=>c.endsWith("/payments"))).toHaveLength(1);
  expect(calls.filter(c=>c==="GET /api/v1/student/payments/7")).toHaveLength(1);
  const paymentTab=page.getByRole("tab",{name:"Học phí & Thanh toán",exact:true});
  await expect(paymentTab).toHaveAttribute("aria-selected","true");
  await page.getByRole("tab",{name:"Bài tập",exact:true}).click();
  await expect(page.getByRole("tabpanel",{name:"Bài tập",exact:true})).toContainText("Bài tập sẽ mở khi thanh toán được xác nhận");
  await expect(page.getByRole("button",{name:"VietQR thanh toán khóa học",exact:true})).toHaveCount(0);
  expect(calls.some(c=>c.endsWith("/assignments"))).toBe(false);
  const paymentReads=()=>calls.filter(c=>c.endsWith("/payments/latest")||c==="GET /api/v1/student/payments/7").length;
  const readsOffTab=paymentReads();
  await page.clock.fastForward(60_000);
  expect(paymentReads()).toBe(readsOffTab);
  await paymentTab.click();
  await expect(page.getByText(`Nội dung chuyển khoản: ${payment.transferReference}`,{exact:true})).toBeVisible();
  expect(calls.filter(c=>c.endsWith("/payments"))).toHaveLength(1);
});
test("uncertain payment result preserves reservation and recovers without another creation",async({page})=>{
  const {calls}=await setupCheckout(page,{paymentFailure:true});await signInCheckout(page);await confirm(page).click();
  await expect(page.getByRole("region",{name:"Xác nhận đăng ký",exact:true}).getByRole("alert")).toContainText("Chưa xác nhận được kết quả.");
  await page.getByRole("link",{name:"Kiểm tra đăng ký và khôi phục thanh toán"}).click();
  await expect(page.getByText(`Nội dung chuyển khoản: ${payment.transferReference}`,{exact:true})).toBeVisible();
  expect(calls.filter(c=>c.endsWith("/payments"))).toHaveLength(1);expect(calls.filter(c=>c.endsWith("/enrollment"))).toHaveLength(1);
});
for (const lostResponse of [true,false]) test(lostResponse
  ? "lost creation response recovers the repriced payment and requires acknowledgment"
  : "direct recovery without a reviewed amount requires acknowledgment",async({page})=>{
  const {calls}=await setupCheckout(page,lostResponse
    ? {priceChanged:true,paymentFailure:true} : {existingPayment:true});
  await signInCheckout(page);
  if(lostResponse){
    await confirm(page).click();
    await page.getByRole("link",{name:"Kiểm tra đăng ký và khôi phục thanh toán"}).click();
  } else {
    await page.goto(`/student/enrollments?id=${enrollmentId}`);
  }
  const gate=page.getByRole("button",{name:"Xác nhận số tiền thanh toán",exact:true});
  for(const refresh of [false,true]){
    if(refresh)await page.reload();
    await expect(gate).toBeVisible();
    await expect(page.getByText(lostResponse?"1.900.000 ₫":"1.800.000 ₫",{exact:true})).toBeVisible();
    await expect(page.getByText(lostResponse?/Học phí đã thay đổi/:/kiểm tra số tiền trước khi chuyển khoản/)).toBeVisible();
    for(const value of [payment.accountNumber,payment.bankName,payment.transferReference]){
      await expect(page.getByText(value,{exact:false})).toHaveCount(0);
    }
    await expect(page.getByRole("button",{name:/Sao chép|VietQR/})).toHaveCount(0);
    expect(calls.some(c=>c.endsWith("/qr-image"))).toBe(false);
  }
  await gate.click();
  await expect(page.getByText(`Nội dung chuyển khoản: ${payment.transferReference}`,{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"VietQR thanh toán khóa học"}).click();
  await expect(page.getByRole("img",{name:"VietQR thanh toán khóa học"})).toBeVisible();
  expect(calls.filter(c=>c.endsWith("/qr-image"))).toEqual(["GET /api/v1/student/payments/7/qr-image"]);
  expect(calls.filter(c=>c.startsWith("POST ")&&c.endsWith("/payments"))).toHaveLength(lostResponse?1:0);
});
for(const reason of ["COURSE_FULL","COURSE_NOT_ENROLLABLE","RECEIVING_ACCOUNT_UNAVAILABLE"])test(`preview blocks ${reason} without mutations`,async({page})=>{
  const {calls}=await setupCheckout(page,{blocked:reason});await signInCheckout(page);await expect(confirm(page)).toBeDisabled();
  expect(calls.filter(c=>c.startsWith("POST /api/v1/student/"))).toEqual([]);
});
for(const state of ["EXPIRED","CANCELLED"])test(`${state} payment hides transfer instructions and protected access`,async({page})=>{
  const fixture=await setupCheckout(page,{existingPayment:true});await signInCheckout(page);fixture.setPaymentStatus(state);
  await page.getByRole("link",{name:"Xem đăng ký hiện có"}).click();
  const panel=page.getByRole("region",{name:"Thanh toán khóa học",exact:true});
  await expect(panel.getByText(state==="EXPIRED"?"Đã hết hạn":"Đã hủy",{exact:true})).toBeVisible();
  await expect(page.getByRole("button",{name:"VietQR thanh toán khóa học",exact:true})).toHaveCount(0);
  await expect(page.getByText(/Nội dung chuyển khoản:/)).toHaveCount(0);await expect(page.getByRole("button",{name:"Mở khóa học"})).toHaveCount(0);
});
test("unsafe login return path is ignored and credentials never enter the URL",async({page})=>{
  await setupCheckout(page);await page.goto("/login?next="+encodeURIComponent("//evil.invalid/checkout"));
  await page.getByLabel("Email",{exact:true}).fill("fixture@example.invalid");await page.getByLabel("Mật khẩu",{exact:true}).fill("fixture-password");
  await page.getByRole("button",{name:"Đăng nhập",exact:true}).click();await expect(page).toHaveURL(/\/student\/dashboard$/);
  expect(page.url()).not.toContain("fixture-password");expect(page.url()).not.toContain("fixture%40");
});
test("denied payment recovery never renders bank details or QR",async({page})=>{
  await setupCheckout(page,{existingPayment:true});await signInCheckout(page);
  await page.route("**/api/v1/student/payments/7",route=>route.fulfill({status:404,json:{code:"PAYMENT_NOT_FOUND",message:"private diagnostic"}}));
  await page.getByRole("link",{name:"Xem đăng ký hiện có"}).click();await expect(page.getByRole("region",{name:"Thanh toán khóa học",exact:true}).getByRole("alert")).toBeVisible();
  await expect(page.getByText(payment.accountNumber,{exact:false})).toHaveCount(0);
  await expect(page.getByRole("button",{name:"VietQR thanh toán khóa học"})).toHaveCount(0);
  await expect(page.getByText("private diagnostic")).toHaveCount(0);
});

test("payment confirmed while revealing VietQR reads the latest state once",async({page})=>{
  const fixture=await setupCheckout(page);
  await signInCheckout(page);
  await confirm(page).click();
  const panel=page.getByRole("region",{name:"Thanh toán khóa học",exact:true});
  const showQr=panel.getByRole("button",{name:"VietQR thanh toán khóa học",exact:true});
  await expect(showQr).toBeVisible();
  const latestReads=()=>fixture.calls.filter(call=>call.endsWith("/payments/latest")).length;
  const before=latestReads();
  let imageRequests=0;
  await page.route("**/api/v1/student/payments/7/qr-image",route=>{
    expect(route.request().method()).toBe("GET");
    expect(route.request().headers().authorization).toBe("Bearer fixture-token");
    imageRequests++;
    fixture.confirmPayment();
    return route.fulfill({status:409,json:{code:"ENROLLMENT_NOT_PAYABLE",message:"Fixture"}});
  });
  await showQr.click();
  const receipt=page.getByRole("region",{name:"Thông tin học phí",exact:true});
  await expect(receipt.getByRole("heading",{name:"Đăng ký khóa học thành công"})).toBeVisible();
  await expect(receipt.getByText("Học phí đã thanh toán",{exact:true})).toBeVisible();
  await expect(receipt.getByText(payment.transferReference,{exact:true})).toBeVisible();
  await expect(receipt.getByText(payment.accountNumber,{exact:true})).toHaveCount(0);
  await expect(receipt.getByRole("img",{name:/VietQR/})).toHaveCount(0);
  await expect(receipt.getByRole("button",{name:"Mở khóa học",exact:true})).toBeVisible();
  expect(imageRequests).toBe(1);
  expect(latestReads()).toBe(before+1);
});

test("server-reported expiry stops polling immediately and keeps recovery available",async({page})=>{
  await page.clock.install({time:new Date(quote.calculatedAt)});
  const fixture=await setupCheckout(page,{existingPayment:true});
  await signInCheckout(page);
  await page.getByRole("link",{name:"Xem đăng ký hiện có"}).click();
  const panel=page.getByRole("region",{name:"Thanh toán khóa học"});
  await expect(panel.getByText("Đang chờ xác nhận thanh toán",{exact:true})).toBeVisible();
  fixture.setPaymentStatus("EXPIRED");
  await page.clock.fastForward(10_000);
  await expect(panel.getByText("Đã hết hạn",{exact:true})).toBeVisible();
  await expect(panel.getByRole("button",{name:"Tạo yêu cầu thanh toán",exact:true})).toBeEnabled();
  await expect(panel.getByRole("timer")).toHaveCount(0);
  await expect(panel.getByText("Đang chờ xác nhận thanh toán",{exact:true})).toHaveCount(0);
  await expect(panel.getByRole("button",{name:"VietQR thanh toán khóa học",exact:true})).toHaveCount(0);
  const reads=fixture.calls.length;
  await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
  await page.clock.fastForward(60_000);
  expect(fixture.calls.length).toBe(reads);
});

test("the QR countdown follows the payment deadline independently of the seat reservation",async({page})=>{
  await page.clock.install({time:new Date(quote.calculatedAt)});
  const fixture=await setupCheckout(page,{existingPayment:true});
  const expiresAt="2030-01-01T00:03:15Z";
  let atDeadline=false, paymentReads=0;
  await page.route("**/api/v1/student/payments/7",route=>{
    expect(route.request().headers().authorization).toBe("Bearer fixture-token");
    paymentReads++;
    return route.fulfill({json:{...payment,expiresAt,status:atDeadline?"EXPIRED":"PENDING"}});
  });
  await signInCheckout(page);
  await page.getByRole("link",{name:"Xem đăng ký hiện có"}).click();
  await page.getByRole("button",{name:"Xác nhận số tiền thanh toán",exact:true}).click();
  const panel=page.getByRole("region",{name:"Thanh toán khóa học",exact:true});
  const timer=panel.getByRole("timer",{name:"Thời gian thanh toán còn lại"});
  await expect(timer).toHaveText("03:15");
  const cutoff=panel.locator(`time[datetime="${expiresAt}"]`).first();
  await expect(cutoff).toContainText("01/01/2030");
  await expect(cutoff).toContainText("07:03");
  const reservation=panel.locator('time[datetime="2030-01-01T00:15:00Z"]');
  await expect(reservation).toContainText("01/01/2030");
  await expect(reservation).toContainText("07:15");
  await page.clock.setFixedTime(new Date("2030-01-01T00:02:05Z"));
  await page.clock.fastForward(125_000);
  await expect(timer).toHaveText("01:10");
  atDeadline=true;
  await page.clock.setFixedTime(new Date(expiresAt));
  await page.clock.fastForward(70_000);
  await expect(timer).toHaveCount(0);
  await expect(panel.getByText("Đã hết hạn",{exact:true})).toBeVisible();
  await expect(panel.getByRole("button",{name:"Tạo yêu cầu thanh toán",exact:true})).toBeEnabled();
  await expect(panel.getByRole("button",{name:"Gia hạn giữ chỗ"})).toHaveCount(0);
  await expect(panel.getByRole("button",{name:"VietQR thanh toán khóa học"})).toHaveCount(0);
  expect(paymentReads).toBeGreaterThanOrEqual(2);
  expect(fixture.calls.some(call=>call.startsWith("POST /api/v1/student/"))).toBe(false);
});

test("expired recovery waits for the authorized read and creates a new request only after a click",async({page})=>{
  await setupCheckout(page,{existingPayment:true});
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  await page.route("**/api/v1/student/payments/7",async route=>{
    expect(route.request().headers().authorization).toBe("Bearer fixture-token");
    await gate;
    return route.fulfill({json:{...payment,status:"EXPIRED"}});
  });
  let creations=0;
  await page.route(`**/api/v1/student/enrollments/${enrollmentId}/payments`,route=>{
    expect(route.request().method()).toBe("POST");
    expect(route.request().headers().authorization).toBe("Bearer fixture-token");
    expect(route.request().headers().cookie).toBeUndefined();
    creations++;
    return route.fulfill({status:201,json:{...payment,id:"8",status:"PENDING"}});
  });
  await signInCheckout(page);
  const loading=page.waitForRequest("**/api/v1/student/payments/7");
  await page.getByRole("link",{name:"Xem đăng ký hiện có"}).click();
  await loading;
  const panel=page.getByRole("region",{name:"Thanh toán khóa học",exact:true});
  const create=panel.getByRole("button",{name:"Tạo yêu cầu thanh toán",exact:true});
  try {
    await expect(panel.getByText("Đang tải thông tin học phí…")).toBeVisible();
    await expect(create).toHaveCount(0);
    await expect(panel.getByRole("timer")).toHaveCount(0);
    expect(creations).toBe(0);
  } finally {release();}
  await expect(panel.getByText("Đã hết hạn",{exact:true})).toBeVisible();
  await expect(create).toBeEnabled();
  expect(creations).toBe(0);
  await create.click();
  await expect(panel.getByText("Đang chờ xác nhận thanh toán",{exact:true})).toBeVisible();
  await expect(panel.getByRole("button",{name:"Xác nhận số tiền thanh toán",exact:true})).toBeVisible();
  await expect(panel.getByRole("img",{name:"VietQR thanh toán khóa học"})).toHaveCount(0);
  expect(creations).toBe(1);
});

test("the scan frame leaves the QR pixels intact and respects pause and reduced motion",async({page})=>{
  await page.emulateMedia({reducedMotion:"no-preference"});
  const fixture=await setupCheckout(page);
  await signInCheckout(page);
  await confirm(page).click();
  const panel=page.getByRole("region",{name:"Thanh toán khóa học",exact:true});
  const waiting=panel.getByText("Đang chờ xác nhận thanh toán",{exact:true});
  await expect(waiting).toBeVisible();
  await panel.getByRole("button",{name:"VietQR thanh toán khóa học",exact:true}).click();
  const qr=panel.getByRole("img",{name:"VietQR thanh toán khóa học",exact:true});
  await expect(qr).toBeVisible();
  const running=()=>panel.evaluate(el=>el.getAnimations({subtree:true})
    .filter(a=>a instanceof CSSAnimation && a.playState==="running").length);
  await expect.poll(running).toBeGreaterThanOrEqual(2);
  // Version 1 has 21 modules plus the four-module quiet zone on each side.
  // Compare each rendered module to the authorized PNG, independent of raster rounding.
  async function checkRenderedQr(){
    const capture=(await qr.screenshot({animations:"allow"})).toString("base64");
    const equal=await qr.evaluate(async (el,encoded)=>{
      const screenshot=new Image();
      screenshot.src="data:image/png;base64,"+encoded;
      await screenshot.decode();
      function modules(image:HTMLImageElement){
        const canvas=document.createElement("canvas");
        canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
        const ctx=canvas.getContext("2d")!;
        ctx.drawImage(image,0,0);
        const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
        const values:number[]=[];
        for(let y=0;y<29;y++)for(let x=0;x<29;x++){
          const i=(Math.floor((y+.5)*canvas.height/29)*canvas.width+Math.floor((x+.5)*canvas.width/29))*4;
          values.push(pixels[i],pixels[i+1],pixels[i+2]);
        }
        return values;
      }
      const reference=modules(el as HTMLImageElement),rendered=modules(screenshot);
      return reference.every((value,i)=>value===rendered[i]);
    },capture);
    expect(equal).toBe(true);
  }
  await checkRenderedQr();
  await panel.getByRole("button",{name:"Tạm dừng hiệu ứng",exact:true}).click();
  await expect.poll(running).toBe(0);
  await expect(waiting).toBeVisible();
  await panel.getByRole("button",{name:"Bật hiệu ứng",exact:true}).click();
  await expect.poll(running).toBeGreaterThanOrEqual(2);
  await page.emulateMedia({reducedMotion:"reduce"});
  await expect.poll(running).toBe(0);
  await expect(waiting).toBeVisible();
  await expect(panel.getByRole("timer",{name:"Thời gian thanh toán còn lại"})).toBeVisible();
  await checkRenderedQr();
  expect(fixture.calls.filter(call=>call.endsWith("/qr-image"))).toHaveLength(1);
});
