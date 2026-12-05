import {expect,test} from "@playwright/test";
import {captureReview} from "../support/ui-review";

test("@public-pages public navigation and contact validation, failure and confirmed submission",async({page},info)=>{
  // Assert our iframe contract without depending on the external Google response.
  await page.route("https://www.google.com/maps/embed?*",route=>route.fulfill({contentType:"text/html",body:"<!doctype html><html lang='vi'><body></body></html>"}));
  let submissions=0,available=false;
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/v1/**",async route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==="/api/v1/auth/csrf")return route.fulfill({json:{token:"synthetic-contact-csrf"}});
    if(path==="/api/v1/auth/contact"){
      submissions++;expect(route.request().method()).toBe("POST");
      expect(route.request().headers()["x-xsrf-token"]).toBe("synthetic-contact-csrf");
      expect(route.request().postDataJSON()).toEqual({fullName:"Học viên demo",email:"demo@example.invalid",phone:"",subject:"Tìm hiểu khóa học",message:"Tôi muốn tìm hiểu lịch học trực tuyến."});
      if (!available) await held;
      return route.fulfill(available?{json:{status:"ACCEPTED_BY_MAIL_SERVER"}}:{status:503,json:{code:"CONTACT_UNAVAILABLE",message:"Unavailable"}});
    }
    return route.fulfill({status:401,json:{code:"AUTHENTICATION_REQUIRED",message:"Authentication required"}});
  });
  await page.goto("/about");
  const brand = page.getByRole("link",{name:"Nền tảng gia sư tiếng Anh — Trang chủ",exact:true});
  const headerLogo = page.locator("header").getByRole("link",{name:"Nền tảng gia sư tiếng Anh — Trang chủ",exact:true}).locator("img:visible");
  await expect(brand).toHaveCount(2);
  await expect(headerLogo).toHaveAttribute("src",(page.viewportSize()?.width ?? 1440)<=760?"/brand/logo-icon-v6.svg":"/brand/logo-full-v6.svg");
  await expect(page.locator('head link[rel="icon"]')).toHaveAttribute("href","/brand/logo-icon-v6.svg");
  await expect(page.getByRole("heading",{level:1})).toHaveText("Về chúng tôi");
  await expect(page.getByRole("link",{name:"Khám phá khóa học",exact:true})).toHaveAttribute("href","/courses");
  await expect(page.locator('a[href="/become-a-teacher"]')).toHaveCount(0);
  for(const title of ["Chào mừng bạn đến với Tiếng Anh Cùng Gia Sư","Mục tiêu của chúng tôi","Học tiếng Anh mọi lúc, mọi nơi","Đồng hành cùng giáo viên","Học tập linh hoạt","Lộ trình rõ ràng","Kết nối giáo viên","Trải nghiệm minh bạch"])
    await expect(page.getByRole('heading',{name:title,exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  for(const heading of await page.locator('main h1, main h2').all()){
    const box=await heading.boundingBox();expect(box).not.toBeNull();expect(box!.width).toBeGreaterThan(200);
  }
  await expect(page.locator("footer").getByRole("link",{name:"Giới thiệu",exact:true})).toHaveAttribute("href","/about");
  await captureReview(page,info,"about");
  await page.goto("/account");
  await expect(page.getByRole("heading",{name:"Đăng nhập",exact:true})).toBeVisible();
  await expect(page.getByRole("banner").locator("img[src^='/brand/']:visible")).toHaveAttribute("src",
    (page.viewportSize()?.width ?? 1440)<=760?"/brand/logo-icon-v6.svg":"/brand/logo-full-v6.svg");
  await expect(page.getByRole("contentinfo").locator("img[src^='/brand/']:visible")).toBeVisible();
  await expect(page.getByRole("link",{name:"Quên mật khẩu?"})).toHaveAttribute("href","/forgot-password");
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await captureReview(page,info,"anonymous-account");
  await page.goto("/about");
  await page.getByRole('link',{name:'Khám phá khóa học',exact:true}).click();
  await expect(page).toHaveURL(/\/courses$/);
  await page.goto('/about');
  if(info.project.name==="mobile")await page.locator("header summary").click();
  const nav=page.getByRole("navigation",{name:info.project.name==="mobile"?"Điều hướng di động":"Điều hướng chính",exact:true});
  await expect(nav.getByRole("link",{name:"Giới thiệu",exact:true})).toHaveAttribute("aria-current","page");
  await nav.getByRole("link",{name:"Liên hệ",exact:true}).click();
  await expect(page).toHaveURL(/\/contact$/);
  await expect(page.getByRole("heading",{level:1})).toHaveText("Liên hệ");
  await expect(page.locator('header a[href="/contact"][aria-current="page"]')).toHaveCount(2);
  await expect(page.getByRole("navigation",{name:"Đường dẫn"})).toBeVisible();
  await expect(page.getByRole("heading",{name:"Giữ liên lạc với chúng tôi",exact:true})).toBeVisible();
  const contact=page.getByRole("region",{name:"Gửi tin nhắn",exact:true});
  await expect(page.getByLabel("Số điện thoại (không bắt buộc)")).toBeVisible();
  await expect(page.getByRole('heading',{name:'Đăng ký nhận tư vấn',exact:true})).toBeVisible();
  const mapFrame=page.locator('main iframe');
  await expect(mapFrame).toBeVisible();
  await expect(mapFrame).toHaveAttribute('src','https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d3834.639338406222!2d108.22228985!3d16.03227955!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x314219ee598df9c5%3A0x3109ad2f035819b5!2zNTY2IE7DumkgVGjDoG5oLCBIw7JhIEPGsOG7nW5nLCDEkMOgIE7hurVuZywgVmnhu4d0IE5hbQ!5e0!3m2!1svi!2s!4v1795005936915!5m2!1svi!2s');
  await expect(mapFrame).toHaveAttribute('src',/^https:\/\/www\.google\.com\/maps\/embed\?pb=/);
  await expect(mapFrame).toHaveAttribute('title','Bản đồ địa chỉ 566 Núi Thành, Đà Nẵng');
  const frameBox=await mapFrame.boundingBox();expect(frameBox).not.toBeNull();expect(frameBox!.height).toBe(info.project.name==="mobile"?300:420);
  await expect(page.locator('main dt')).toHaveCount(3);
  await expect(page.locator('main dd').filter({hasText:'566 Núi Thành, phường Hòa Cường, thành phố Đà Nẵng, Việt Nam'})).toBeVisible();
  await expect(page.getByRole('link',{name:'0905700682',exact:true})).toHaveAttribute('href','tel:+84905700682');
  await expect(page.getByRole('link',{name:'viehoang21104@gmail.com',exact:true})).toHaveAttribute('href','mailto:viehoang21104@gmail.com');
  const map=page.getByRole('region',{name:'Vị trí liên hệ',exact:true});
  await expect(map.locator(':scope > *')).toHaveCount(1);
  await expect(map.locator(':scope > iframe')).toBeVisible();
  await expect(map).toHaveText('');
  const mapBox=await map.boundingBox();expect(mapBox).not.toBeNull();expect(mapBox!.width).toBeGreaterThan(250);
  await expect(page.locator('main')).not.toContainText('{{CONTACT_');
  await expect(page.locator('footer a[href="/become-a-teacher"]')).toHaveCount(1);
  await page.getByRole('link',{name:'Gửi nhu cầu tư vấn',exact:true}).click();
  await expect(page).toHaveURL(/#gui-tin-nhan$/);
  await expect(contact).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Họ và tên",{exact:true})).toBeFocused();
  const send=contact.getByRole("button",{name:"Gửi tin nhắn",exact:true});
  await send.hover();
  await expect(send).toHaveCSS("background-color",await send.evaluate(button=>{
    const sample=document.createElement("span");
    sample.style.color="var(--ui-accent-hover)";
    button.append(sample);
    const color=getComputedStyle(sample).color;
    sample.remove();
    return color;
  }));
  await page.getByRole("button",{name:"Gửi tin nhắn"}).click();expect(submissions).toBe(0);
  await page.getByLabel("Họ và tên",{exact:true}).fill("Học viên demo");
  await page.getByLabel("Email",{exact:true}).fill("invalid");
  await page.getByLabel("Tiêu đề",{exact:true}).fill("Tìm hiểu khóa học");
  await page.getByLabel("Nội dung",{exact:true}).fill("Tôi muốn tìm hiểu lịch học trực tuyến.");
  await page.getByRole("button",{name:"Gửi tin nhắn"}).click();expect(submissions).toBe(0);
  await page.getByLabel("Email",{exact:true}).fill("demo@example.invalid");
  try {
    await send.click();
    await expect.poll(()=>submissions).toBe(1);
    await expect(contact.getByRole("button",{name:"Đang gửi…"})).toBeDisabled();
    await expect(contact.locator("form")).toHaveAttribute("aria-busy","true");
  } finally { release(); }
  // Next.js also exposes a page-level route-announcement alert.
  await expect(contact.getByRole("alert")).toContainText("Chưa gửi lời nhắn");
  available=true;await page.getByRole("button",{name:"Gửi tin nhắn"}).click();
  await expect(contact.getByRole("status")).toContainText("Máy chủ thư đã tiếp nhận");expect(submissions).toBe(2);
  await expect(page.getByLabel("Nội dung",{exact:true})).toHaveValue("");
  await expect(page.locator("footer").getByRole("link",{name:"Gửi lời nhắn",exact:true})).toHaveAttribute("href","/contact");
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await captureReview(page,info,"contact");
});
