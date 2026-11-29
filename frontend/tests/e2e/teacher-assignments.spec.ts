import { expect, test, type Page } from "@playwright/test";
import { captureReview } from "../support/ui-review";
import { fileName, speakingPdf } from "../support/assignment-document";

const courseId = "723";
const root = "/api/v1/teacher/courses/" + courseId;
const collection = root + "/assignments";
const course = {
  id: courseId, name: "Tiếng Anh giao tiếp · Lớp minh họa", status: "PUBLISHED",
  category: { id: "9", name: "Giao tiếp", active: true }, description: "Lớp minh họa cho kiểm thử.",
  tuition: { amount: "500000", currency: "VND" }, minStudents: 1, maxStudents: 15,
  plannedStartDate: "2031-03-14", timezone: "Asia/Ho_Chi_Minh", sessionCount: 5,
};
const lesson = {
  id: "831", courseId, sessionNumber: 2, title: "Giới thiệu bản thân",
  scheduledStartAt: "2031-03-21T10:00:00Z", scheduledEndAt: "2031-03-21T11:30:00Z", status: "SCHEDULED",
};
const example = {
  id: "941", courseId, title: "Giới thiệu bản thân bằng tiếng Anh",
  instructions: "Viết một đoạn giới thiệu từ 80 đến 100 từ. Nêu công việc, sở thích và một mục tiêu học tập." as string | null,
  sessionId: null as string | null, dueAt: "2031-03-28T14:00:00Z", maxScore: 10, status: "DRAFT",
};
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function openAssignments(page: Page, items: (typeof example)[] = [], lessons = [lesson], create = example) {
  const writes: string[] = [];
  await page.route("**/api/v1/**", async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path.endsWith("/auth/csrf")) return route.fulfill({ json: { token: "assignment-fixture" } });
    if (path.endsWith("/auth/login")) return route.fulfill({ json: { accessToken: "fixture", tokenType: "Bearer" } });
    if (path.endsWith("/users/me")) return route.fulfill({ json: { id: "31", role: "TEACHER", emailVerified: true } });
    if (path.endsWith("/teacher/onboarding")) return route.fulfill({ json: { applicationId: "37", status: "APPROVED" } });
    if (path === root && req.method() === "GET") return route.fulfill({ json: course });
    if (path === root + "/meeting") return route.fulfill({ json: {} });
    if (path === root + "/sessions") return route.fulfill({ json: { items: lessons, page: 0, size: 100, hasNext: false } });
    if (!path.startsWith(collection)) return route.fulfill({ status: 404, json: { code: "NOT_FOUND" } });
    expect(req.headers().authorization).toBe("Bearer fixture");
    if (req.method() === "GET" && path === collection) {
      return route.fulfill({ json: { items, page: 0, size: 20, hasNext: false } });
    }
    if (req.method() === "GET" && path.endsWith("/documents")) return route.fulfill({json:[]});
    writes.push(req.method() + " " + path);
    if (req.method() === "POST" && path === collection) {
      const { requestId, ...fields } = req.postDataJSON();
      expect(requestId).toMatch(/^[a-f0-9-]{36}$/i);
      expect(fields).toEqual({ title: create.title, instructions: create.instructions,
        dueAt: expect.any(String), sessionId: null, maxScore: 10 });
      expect(Date.parse(fields.dueAt)).toBe(Date.parse(example.dueAt));
      items.push({ ...example, ...fields });
      return route.fulfill({ status: 201, json: items[0] });
    }
    const item = items.find(entry => path === collection + "/" + entry.id || path === collection + "/" + entry.id + "/publish");
    if (item && req.method() === "PUT" && path === collection + "/" + item.id) {
      const fields = req.postDataJSON();
      Object.assign(item, fields);
      return route.fulfill({ json: item });
    }
    if (item && req.method() === "POST" && path === collection + "/" + item.id + "/publish") {
      item.status = "PUBLISHED";
      return route.fulfill({ json: item });
    }
    if (item && req.method() === "DELETE" && path === collection + "/" + item.id) {
      items.splice(items.indexOf(item), 1);
      return route.fulfill({ status: 204 });
    }
    throw new Error("Unexpected assignment fixture request: " + req.method() + " " + path);
  });
  await page.goto("/login?next=/teacher/courses/" + courseId);
  await page.getByLabel("Email", { exact: true }).fill("teacher@example.invalid");
  await page.getByLabel("Mật khẩu", { exact: true }).fill("synthetic-password");
  await button(page, "Đăng nhập").click();
  await page.getByRole("navigation", { name: "Các phần của khóa học" }).getByRole("button", { name: "Bài tập", exact: true }).click();
  return writes;
}

test("Teacher creates a course-wide draft, attaches a session and publishes it once", async ({ page }, info) => {
  const writes = await openAssignments(page);
  const sections = page.getByRole("navigation", {name:"Các phần của khóa học"}).getByRole("button");
  if (page.viewportSize()?.width === 390) {
    const bounds = await sections.evaluateAll(buttons => buttons.map(button => {
      const {top, height} = button.getBoundingClientRect();
      return {top, height};
    }));
    expect(bounds).toHaveLength(5);
    expect(new Set(bounds.map(button => button.top)).size).toBeLessThanOrEqual(2);
    expect(bounds.every(button => button.height >= 44)).toBe(true);
  }
  await button(page, "Tạo bài tập").click();
  const save = button(page, "Lưu bản nháp");
  await save.click();
  await expect(page.getByRole("alert").filter({ hasText: "Nhập tiêu đề bài tập." })).toBeVisible();
  expect(writes).toEqual([]);
  await page.getByLabel("Tiêu đề bài tập", { exact: true }).fill(example.title);
  await page.getByLabel("Hướng dẫn (không bắt buộc)", { exact: true }).fill(example.instructions!);
  const deadline = page.getByLabel("Hạn nộp", {exact:true});
  await expect(deadline).toHaveAccessibleDescription(/giờ Việt Nam \(24 giờ\)/);
  await deadline.fill("31/02/2031 21:00");
  await page.getByLabel("Điểm tối đa", { exact: true }).fill("10");
  await save.click();
  await expect(page.getByRole("alert").filter({hasText:"Ngày giờ không hợp lệ."})).toBeVisible();
  expect(writes).toEqual([]);
  await deadline.fill("28/03/2031 21:00");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await captureReview(page, info, "teacher-assignment-form", "viewport");
  await save.click();
  const card = page.getByRole("article", { name: example.title, exact: true });
  await expect(card).toContainText("Bản nháp");
  await expect(card).toContainText("Toàn khóa học");
  await expect(card.locator("time")).toHaveText("21:00 28/03/2031");
  await expect(card).not.toContainText("Asia/Ho_Chi_Minh");
  await card.getByRole("button", { name: "Chỉnh sửa", exact: true }).click();
  await expect(page.getByLabel("Tiêu đề bài tập", { exact: true })).toHaveValue(example.title);
  await expect(deadline).toHaveValue("28/03/2031 21:00");
  await page.getByRole("combobox", { name: "Buổi học (không bắt buộc)", exact: true }).selectOption(lesson.id);
  await save.click();
  await expect(card).toContainText(/Buổi 2/);
  await card.getByRole("button", { name: "Xuất bản", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Xuất bản bài tập", exact: true });
  await expect(dialog).toContainText(example.title);
  await expect(dialog).toContainText(course.name);
  await dialog.getByRole("button", { name: "Xác nhận xuất bản" }).click();
  await expect(card).toContainText("Đã xuất bản");
  await expect(card.getByRole("button", { name: /Chỉnh sửa|Xóa bản nháp|Xuất bản/ })).toHaveCount(0);
  const details = card.getByText("Hướng dẫn và tài liệu", { exact: true });
  if (!(await card.getByText(example.instructions!, { exact: true }).isVisible())) await details.click();
  await expect(card).toContainText(example.instructions!);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env.TASK009_UI_IMAGES) {
    await page.evaluate(() => window.scrollTo({top:0, behavior:"instant"}));
  }
  await captureReview(page, info, "teacher-assignment-published", "viewport");
  expect(writes).toEqual(["POST " + collection, "PUT " + collection + "/" + example.id, "POST " + collection + "/" + example.id + "/publish"]);
});

test("an unchanged deadline preserves the original instant and a new Vietnam midnight rolls back to the previous UTC date", async ({page}) => {
  const original = "2031-03-28T17:05:26.123456Z";
  const assignment = {...example, dueAt:original};
  await openAssignments(page, [assignment]);
  const card = page.getByRole("article", {name:example.title});
  const edit = card.getByRole("button", {name:"Chỉnh sửa"});
  const input = page.getByLabel("Hạn nộp", {exact:true});
  await edit.click();
  await expect(input).toHaveValue("29/03/2031 00:05");
  await button(page, "Lưu bản nháp").click();
  await expect(edit).toBeVisible();
  expect(assignment.dueAt).toBe(original);
  await edit.click();
  await page.locator('input[type="datetime-local"]').fill("2031-03-30T00:15", {force:true});
  await expect(input).toHaveValue("30/03/2031 00:15");
  await button(page, "Lưu bản nháp").click();
  await expect(card.locator("time")).toHaveText("00:15 30/03/2031");
  expect(assignment.dueAt).toBe("2031-03-29T17:15:00.000Z");
});

test("Teacher can cancel deletion and then delete only the selected draft", async ({ page }) => {
  const writes = await openAssignments(page, [{ ...example }]);
  const card = page.getByRole("article", { name: example.title });
  await card.getByRole("button", { name: "Xóa bản nháp" }).click();
  const dialog = page.getByRole("dialog", { name: "Xóa bản nháp", exact: true });
  await expect(dialog).toContainText(example.title);
  await dialog.getByRole("button", { name: "Hủy", exact: true }).click();
  expect(writes).toHaveLength(0);
  await card.getByRole("button", { name: "Xóa bản nháp" }).click();
  await dialog.getByRole("button", { name: "Xác nhận xóa" }).click();
  await expect(card).toHaveCount(0);
  await expect(button(page, "Tạo bài tập")).toBeEnabled();
  expect(writes).toEqual(["DELETE " + collection + "/" + example.id]);
});

test("a rejected publication shows the server error and keeps the draft", async ({ page }) => {
  await openAssignments(page, [{ ...example }]);
  let attempts = 0;
  await page.route(url => url.pathname === collection + "/" + example.id + "/publish", route => {
    expect(route.request().method()).toBe("POST");
    attempts++;
    return route.fulfill({ status: 409, json: { code: "ASSIGNMENT_PUBLISH_CONFLICT", message: "Conflict" } });
  });
  const card = page.getByRole("article", { name: example.title });
  await card.getByRole("button", { name: "Xuất bản", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Xác nhận xuất bản" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Chỉ có thể xuất bản bài tập còn hạn" })).toBeVisible();
  await expect(card).toContainText("Bản nháp");
  await expect(card.getByText("Đã xuất bản", { exact: true })).toHaveCount(0);
  expect(attempts).toBe(1);
});

test("editing a draft with a cancelled session requires an explicit replacement or course-wide selection", async ({ page }) => {
  const writes = await openAssignments(page, [{ ...example, sessionId: lesson.id }], [{ ...lesson, status: "CANCELLED" }]);
  const card = page.getByRole("article", { name: example.title });
  await expect(card).toContainText("(đã hủy)");
  await card.getByRole("button", { name: "Chỉnh sửa" }).click();
  const session = page.getByRole("combobox", { name: "Buổi học (không bắt buộc)" });
  await expect(session).toHaveValue(lesson.id);
  await button(page, "Lưu bản nháp").click();
  await expect(page.getByRole("alert").filter({ hasText: "Chọn buổi học còn lịch hoặc chọn toàn khóa học." })).toBeVisible();
  expect(writes).toEqual([]);
  await session.selectOption("");
  await button(page, "Lưu bản nháp").click();
  await expect(card).toContainText("Toàn khóa học");
  expect(writes).toEqual(["PUT " + collection + "/" + example.id]);
});

const speaking = { ...example, title: "Ghi âm giới thiệu bản thân bằng tiếng Anh trong 2 phút.", instructions: null };
const documentsPath = collection + "/" + speaking.id + "/documents";
const pdfUpload = {name:fileName, mimeType:"application/pdf", buffer:speakingPdf};

async function prepareSpeakingDraft(page: Page) {
  await button(page, "Tạo bài tập").click();
  await page.getByLabel("Tiêu đề bài tập", {exact:true}).fill(speaking.title);
  await page.getByLabel("Hạn nộp", {exact:true}).fill("28/03/2031 21:00");
  await page.getByLabel("Điểm tối đa", {exact:true}).fill("10");
  const picker = page.getByLabel("Tệp tài liệu bài tập", {exact:true});
  await expect(page.getByText("Chưa chọn tệp", {exact:true})).toBeVisible();
  await expect(page.getByText("Chọn tệp", {exact:true})).toBeVisible();
  await expect(picker).toHaveAttribute("accept", ".pdf,.docx");
  await expect(picker).toHaveAccessibleDescription("PDF hoặc DOCX, tối đa 5 MiB.");
  await picker.focus();
  const choosing = page.waitForEvent("filechooser");
  await picker.press("Enter");
  await (await choosing).setFiles(pdfUpload);
  await expect(page.getByText(fileName, {exact:true})).toBeVisible();
}

test("Teacher attaches, downloads and replaces a private PDF on a draft before publishing", async ({page}, info) => {
  const writes = await openAssignments(page, [], [lesson], speaking);
  let currentName = "";
  const uploads: string[] = [];
  await page.route(url => url.pathname === documentsPath || url.pathname === documentsPath + "/17", async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    expect(req.headers().authorization).toBe("Bearer fixture");
    const metadata = () => ({id:"17", fileName:currentName, contentType:"application/pdf", fileSize:speakingPdf.length});
    if (req.method() === "GET") {
      if (path === documentsPath) return route.fulfill({json:currentName ? [metadata()] : []});
      return route.fulfill({contentType:"application/octet-stream", body:speakingPdf});
    }
    expect(req.method()).toBe("POST");
    expect(req.headers()["content-type"]).toMatch(/^multipart\/form-data; boundary=/);
    const raw = req.postDataBuffer()!;
    currentName = uploads.length ? "de-noi-moi.pdf" : fileName;
    expect(raw.includes(Buffer.from('name="file"; filename="' + currentName + '"'))).toBeTruthy();
    expect(raw.includes(speakingPdf)).toBeTruthy();
    uploads.push(path);
    return route.fulfill({json:metadata()});
  });
  await prepareSpeakingDraft(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env.TASK009_UI_IMAGES) {
    await page.locator('form input[type="file"]').evaluate(input => input.closest("label")?.scrollIntoView({block:"center",behavior:"instant"}));
  }
  await captureReview(page, info, "teacher-speaking-assignment-form", "viewport");
  await button(page, "Lưu bản nháp").click();
  const card = page.getByRole("article", {name:speaking.title});
  await expect(card).toContainText("Bản nháp");
  await card.getByText("Hướng dẫn và tài liệu", {exact:true}).click();
  const downloaded = page.waitForEvent("download");
  await card.getByRole("button", {name:"Tải tài liệu · " + fileName}).click();
  const download = await downloaded;
  expect(download.suggestedFilename()).toBe(fileName);
  const stream = await download.createReadStream();
  expect(stream).toBeTruthy();
  const parts: Buffer[] = [];
  for await (const part of stream!) parts.push(part);
  expect(Buffer.concat(parts).equals(speakingPdf)).toBe(true);
  await card.getByRole("button", {name:"Chỉnh sửa"}).click();
  await expect(page.getByText("Chọn tệp thay thế", {exact:true})).toBeVisible();
  await page.getByLabel("Thay tệp tài liệu").setInputFiles({...pdfUpload,name:"de-noi-moi.pdf"});
  await button(page, "Lưu bản nháp").click();
  await card.getByRole("button", {name:"Xuất bản",exact:true}).click();
  await page.getByRole("dialog").getByRole("button", {name:"Xác nhận xuất bản"}).click();
  await expect(card).toContainText("Đã xuất bản");
  await expect(card.getByRole("button", {name:"Chỉnh sửa"})).toHaveCount(0);
  expect(uploads).toEqual([documentsPath, documentsPath + "/17"]);
  expect(writes).toEqual(["POST " + collection,"PUT " + collection + "/" + example.id,"POST " + collection + "/" + example.id + "/publish"]);
});

test("unavailable storage preserves the saved draft and accepts a validated document link", async ({page}) => {
  const writes = await openAssignments(page, [], [lesson], speaking);
  let attempts = 0;
  await page.route(url => url.pathname === documentsPath, route => {
    if (route.request().method() === "GET") return route.fallback();
    expect(route.request().method()).toBe("POST");
    attempts++;
    return route.fulfill({status:503, json:{code:"DOCUMENT_STORAGE_UNAVAILABLE",message:"Storage unavailable"}});
  });
  await prepareSpeakingDraft(page);
  await button(page, "Lưu bản nháp").click();
  await expect(page.getByRole("alert").filter({hasText:"Kho tài liệu hiện không khả dụng"})).toBeVisible();
  await expect(page.getByLabel("Tệp tài liệu bài tập")).toHaveValue("");
  await expect(page.getByText("Chưa chọn tệp", {exact:true})).toBeVisible();
  const link = page.getByLabel("Liên kết tài liệu Google Drive (thay cho tệp)");
  await link.fill("https://example.invalid/doc");
  await button(page, "Lưu bản nháp").click();
  await expect(page.getByRole("alert").filter({hasText:"Nhập liên kết chia sẻ Google Drive"})).toBeVisible();
  const url = "https://docs.google.com/document/d/fixture833/edit?usp=sharing";
  await link.fill(url);
  await button(page, "Lưu bản nháp").click();
  const card = page.getByRole("article", {name:speaking.title});
  await card.getByText("Hướng dẫn và tài liệu", {exact:true}).click();
  await expect(card.getByRole("link", {name:"Mở tài liệu trên Google Drive"})).toHaveAttribute("href",url);
  expect(writes).toEqual(["POST " + collection,"PUT " + collection + "/" + example.id]);
  expect(attempts).toBe(1);
});

test("Teacher grades a submission and edits it to feedback only", async ({page}, info) => {
  await openAssignments(page,[{...speaking,status:"PUBLISHED"}]);
  const path = collection + "/" + example.id + "/submissions";
  let grade: {score:number|null; feedback:string; gradedAt:string}|null=null;
  let writes=0;
  await page.route(url => url.pathname === path,route => route.fulfill({json:{page:0,hasNext:false,items:[
    {studentId:"41",studentName:"Trần Minh Anh",answer:"My name is Minh Anh.",driveUrl:null,submittedAt:"2031-03-25T10:30:00Z",grade}
  ]}}));
  await page.route(url=>url.pathname === path+"/41/grade", route=>{
    expect(route.request().method()).toBe("PUT");
    const b=route.request().postDataJSON();
    expect(b.expectedGradedAt).toBe(grade?.gradedAt ?? null);
    writes++;
    grade={score:b.score,feedback:b.feedback,gradedAt:"2031-03-25T11:30:0"+writes+"Z"};
    return route.fulfill({json:grade});
  });
  const card=page.getByRole("article",{name:speaking.title});
  await card.getByText("Bài học viên đã nộp",{exact:true}).click();
  await card.getByRole("button",{name:"Chấm bài",exact:true}).click();
  await card.getByRole("button",{name:"Lưu kết quả"}).click();
  await expect(card.getByRole("alert")).toContainText("Nhập điểm hoặc nhận xét");
  await card.getByLabel("Điểm (tối đa").fill("8.5");
  await card.getByLabel("Nhận xét của gia sư").fill("Phát âm rõ, cần chú ý trọng âm.");
  await card.getByRole("button",{name:"Lưu kết quả"}).click();
  await expect(card).toContainText("Điểm: 8,5 / 10");
  await card.getByRole("button",{name:"Sửa kết quả"}).click();
  await expect(card.getByLabel("Điểm (tối đa")).toHaveValue("8.5");
  await card.getByLabel("Nhận xét của gia sư").scrollIntoViewIfNeeded();
  await captureReview(page,info,"teacher-grade-editor","viewport");
  await card.getByLabel("Điểm (tối đa").fill("");
  await card.getByRole("button",{name:"Lưu kết quả"}).click();
  await expect(card.getByText("Đã chấm",{exact:true})).toBeVisible();
  await expect(card).not.toContainText("Điểm: 8,5");
  expect(writes).toBe(2);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("owning Teacher opens final speaking submissions and sees only valid Drive links", async ({page}, info) => {
  const writes = await openAssignments(page, [{...speaking,status:"PUBLISHED"}]);
  const url = "https://drive.google.com/file/d/audioFixture2/view?usp=sharing";
  const previousAnswer = "My name is Bình.\nI enjoy learning English.";
  let reads = 0;
  await page.route(u => u.pathname === collection + "/" + example.id + "/submissions", route => {
    const req = route.request();
    expect(req.method()).toBe("GET");
    expect(req.headers().authorization).toBe("Bearer fixture");
    expect(new URL(req.url()).search).toBe("?page=0&size=20");
    reads++;
    const submittedAt = "2031-03-25T10:30:00Z";
    return route.fulfill({json:{page:0,size:20,hasNext:false,items:[
      {studentId:"41",studentName:"An · Lớp minh họa",driveUrl:url,submittedAt},
      {studentId:"42",studentName:"Bình · Lớp minh họa",answer:previousAnswer,driveUrl:null,submittedAt},
      {studentId:"43",studentName:"Chi · Lớp minh họa",driveUrl:"https://example.invalid/private",submittedAt},
    ]}});
  });
  const card = page.getByRole("article", {name:speaking.title});
  await expect(card).toBeVisible();
  expect(reads).toBe(0);
  await card.getByText("Bài học viên đã nộp", {exact:true}).click();
  await expect(card).toContainText("An · Lớp minh họa");
  const link = card.getByRole("link", {name:"Mở bài trên Google Drive"});
  await expect(link).toHaveCount(1);
  await expect(link).toHaveAttribute("href",url);
  await expect(link).toHaveAttribute("rel","noopener noreferrer");
  const earlierSubmission = card.getByRole("listitem").filter({hasText:"Bình · Lớp minh họa"});
  await expect(earlierSubmission.locator("p")).toHaveText(previousAnswer);
  await expect(earlierSubmission.getByRole("link")).toHaveCount(0);
  await expect(earlierSubmission).not.toContainText("Không có liên kết Google Drive.");
  await expect(card.getByText("Không có liên kết Google Drive.")).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env.TASK009_UI_IMAGES) {
    await earlierSubmission.evaluate(row => row.closest("details")?.scrollIntoView({block:"center", behavior:"instant"}));
  }
  await captureReview(page, info, "teacher-speaking-submissions", "viewport");
  expect(reads).toBe(1);
  expect(writes).toEqual([]);
});
