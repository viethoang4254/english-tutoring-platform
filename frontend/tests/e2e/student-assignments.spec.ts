import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { captureReview } from "../support/ui-review";
import { readFile } from "node:fs/promises";
import { fileName, speakingPdf } from "../support/assignment-document";
import { calendarFixture } from "../support/student-calendar";
import { openStudentNavigation } from "../support/student-navigation";

const courseTitle = "Tiếng Anh trong công việc · Lớp minh họa";
const enrollmentId = "753";
const collection = "/api/v1/student/enrollments/" + enrollmentId + "/assignments";
const finalTime = "2026-10-18T03:00:00Z";
const title = "Ghi âm giới thiệu bản thân bằng tiếng Anh trong 2 phút";
const instructions = "Đọc tài liệu hướng dẫn, ghi âm hai phút rồi nộp liên kết bản ghi.";
const firstDraft = "https://drive.google.com/drive/folders/fixtureRecordings";
const studentAnswer = "https://drive.google.com/file/d/fixtureRecording/view?usp=sharing";
const linkLabel = "Liên kết Google Drive của bài làm";
const activity = {
  id: "531", courseId: "42", title, instructions, dueAt: "2026-10-22T14:00:00Z",
  maxScore: 10, status: "PUBLISHED", sessionId: "101", sessionNumber: 1,
  submissionStatus: "NONE", overdue: false,
};
const oldActivity = { ...activity, id: "532", title: "Luyện viết lời chào", instructions: "Soạn lời chào cho một buổi họp đầu tuần.", dueAt: "2026-10-17T14:00:00Z",
  sessionId: null, sessionNumber: null, submissionStatus: "DRAFT", overdue: true };
const region = (page: Page) => page.getByRole("tabpanel", { name: "Bài tập", exact: true });
const action = (page: Page, name: string) => region(page).getByRole("button", { name, exact: true });

async function openCourse(page: Page, mode: "active" | "pending" | "empty" | "denied" | "deadline" = "active") {
  await calendarFixture(page);
  const enrollment = { id: enrollmentId, courseId: "42", courseTitle, status: mode === "pending" ? "PENDING" : "ACTIVE",
    enrolledAt: mode === "pending" ? null : finalTime, seatReservedUntil: null, reservationExpired: false,
    cancelledAt: null, cancellationReason: null, createdAt: finalTime, updatedAt: finalTime };
  await page.route("**/api/v1/student/enrollments*", route => route.fulfill({ json: { items: [enrollment], page: 0, size: 20, hasNext: false } }));
  await page.route("**/api/v1/student/enrollments/" + enrollmentId, route => route.fulfill({ json: enrollment }));
  const paymentReads: string[] = [];
  await page.route("**/payments/latest", route => {
    paymentReads.push(route.request().method());
    return mode === "pending" ? route.fulfill({status:204}) : route.fulfill({json:{id:"61"}});
  });
  await page.route("**/api/v1/student/payments/61", route => route.fulfill({json:{
    id:"61",enrollmentId,status:"CONFIRMED",finalAmount:"500000",currency:"VND",expiresAt:finalTime,
  }}));
  await page.route("**/api/v1/public/courses/42", route => route.fulfill({ json: {
    course: {id:"42",name:courseTitle,description:"Thực hành giao tiếp qua email.",category:{id:"14",name:"Giao tiếp"},
      teacher:{id:"55",fullName:"Gia sư minh họa"},tuition:{amount:"500000",currency:"VND"},
      timezone:"Asia/Ho_Chi_Minh",plannedStartDate:"2026-10-18",sessionCount:2},
    rules:[],outline:{stages:[]},
  } }));
  const current = { ...activity };
  let answer: string | null = null, submittedAt: string | null = null;
  const writes: string[] = [], reads: string[] = [];
  await page.route(url => url.pathname === collection || url.pathname.startsWith(collection + "/"), async route => {
    const request = route.request(), path = new URL(request.url()).pathname, method = request.method();
    expect(request.headers().authorization).toBe("Bearer test-access");
    if (method === "GET") {
      reads.push(path);
      if (mode === "denied") return route.fulfill({ status:403, json:{code:"ACCESS_DENIED", message:"PRIVATE_FIXTURE_MESSAGE"} });
      if (path === collection) return route.fulfill({ json:{items:mode === "empty" ? [] : [current, oldActivity],page:0,size:20,hasNext:false} });
      if (path === collection + "/" + current.id) return route.fulfill({json:{assignment:current,answer,submittedAt}});
      if (path === collection + "/" + oldActivity.id) return route.fulfill({json:{assignment:oldActivity,answer:"My earlier draft.",submittedAt:null}});
      if (path === collection + "/" + current.id + "/documents") return route.fulfill({json:[{id:"57",fileName,contentType:"application/pdf",fileSize:speakingPdf.length}]});
      if (path === collection + "/" + current.id + "/documents/57") return route.fulfill({contentType:"application/octet-stream",headers:{"Content-Disposition":'attachment; filename="' + fileName + '"',"X-Content-Type-Options":"nosniff"},body:speakingPdf});
      if (path === collection + "/" + oldActivity.id + "/documents") return route.fulfill({json:[]});
    } else if (path === collection + "/" + current.id + "/submission") {
      expect(["PUT","POST"]).toContain(method);
      const expectedAnswer = method === "PUT" && answer === null ? firstDraft : studentAnswer;
      expect(request.postDataJSON()).toEqual({answer:expectedAnswer});
      writes.push(method);
      if (mode === "deadline") {
        current.overdue = true;
        return route.fulfill({status:409,json:{code:"SUBMISSION_DEADLINE_PASSED",message:"PRIVATE_FIXTURE_MESSAGE"}});
      }
      answer = request.postDataJSON().answer;
      current.submissionStatus = method === "PUT" ? "DRAFT" : "SUBMITTED";
      if (method === "POST") submittedAt = finalTime;
      return route.fulfill({json:{assignment:current,answer,submittedAt}});
    }
    throw new Error("Unexpected assignment fixture request: " + method + " " + path);
  });
  await page.goto("/login");
  await page.getByLabel("Email", {exact:true}).fill("student@example.invalid");
  await page.getByLabel("Mật khẩu", {exact:true}).fill("fixture-password");
  await page.getByRole("button", {name:"Đăng nhập",exact:true}).click();
  await expect(page).toHaveURL(/\/student\/dashboard$/, {timeout:20_000});
  await openStudentNavigation(page);
  await page.getByRole("navigation", {name:"Điều hướng học viên"}).getByRole("link", {name:"Khóa học của tôi",exact:true}).click();
  await page.getByRole("link", {name:courseTitle,exact:true}).click();
  const initialTab = mode === "pending" ? "Học phí & Thanh toán" : "Học tập";
  await expect(page.getByRole("tab", {name:initialTab,exact:true})).toHaveAttribute("aria-selected","true");
  expect(reads).toEqual([]);
  if (mode !== "pending") expect(paymentReads).toEqual([]);
  await page.getByRole("tab", {name:"Bài tập",exact:true}).click();
  await expect(region(page)).toBeVisible();
  return {writes,reads,paymentReads};
}

async function screenshot(page: Page, info: TestInfo, state: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (!process.env.TASK009_UI_IMAGES) return;
  await region(page).evaluate(element => element.scrollIntoView({block:"start",behavior:"instant"}));
  await captureReview(page, info, "student-assignment-" + state, "viewport");
}

test.describe("@student-assignments", () => {
  for (const score of [8.5,null]) {
    test("Student sees private grading result and original receipt, score " + score, async ({page},info) => {
      await openCourse(page);
      await page.route(url=>url.pathname===collection+"/"+activity.id,route=>route.fulfill({json:{
        assignment:{...activity,submissionStatus:"GRADED"},submittedAt:finalTime,answer:studentAnswer,driveUrl:studentAnswer,
        grade:{score,feedback:"Phát âm rõ, cần chú ý trọng âm.",gradedAt:"2026-10-20T04:15:00Z"}
      }}));
      await region(page).getByRole("article",{name:title,exact:true}).getByRole("button").click();
      const result=page.getByRole("region",{name:"Kết quả chấm bài"});
      await expect(result).toContainText("Phát âm rõ");
      await expect(result).toContainText("20/10/2026");
      if (score === null) await expect(result).not.toContainText("Điểm:");
      else await expect(result).toContainText("Điểm: 8,5 / 10");
      await expect(region(page).getByText("Đã chấm",{exact:true})).toBeVisible();
      await expect(region(page).getByRole("link",{name:"Mở bài làm trên Google Drive"})).toHaveAttribute("href",studentAnswer);
      await expect(region(page).getByRole("button",{name:"Nộp bài",exact:true})).toHaveCount(0);
      await result.scrollIntoViewIfNeeded();
      if (score !== null) await captureReview(page,info,"student-graded-result","viewport");
      expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  }
  test("Student saves and edits a draft, cancels confirmation, then submits it once and reads the receipt", async ({page}, info) => {
    const {writes,paymentReads} = await openCourse(page);
    const fees = page.getByRole("region", {name:"Thông tin học phí", exact:true});
    await expect(fees).toHaveCount(0);
    await expect(page.getByRole("button",{name:"Tải lại thanh toán",exact:true})).toHaveCount(0);
    await expect(page.getByRole("button",{name:"Tạo yêu cầu thanh toán",exact:true})).toHaveCount(0);
    const listItem = region(page).getByRole("article", {name:title,exact:true});
    await expect(listItem).toContainText("Chưa làm");
    await expect(listItem).toContainText(instructions);
    await expect(region(page)).toContainText("Quá hạn");
    await screenshot(page,info,"list");
    await listItem.getByRole("button",{name:"Mở bài tập"}).click();
    const input = region(page).getByRole("textbox",{name:linkLabel});
    await expect(region(page)).toContainText(instructions);
    await expect(region(page)).toContainText("cấp quyền xem cho gia sư");
    await expect(region(page).getByRole("heading",{name:title,level:2})).toBeVisible();
    await expect(region(page).getByText(courseTitle,{exact:true})).toHaveCount(0);
    await expect(region(page).getByRole("button",{name:"Tải tài liệu · " + fileName})).toContainText("PDF");
    await screenshot(page,info,"detail");
    const downloadEvent = page.waitForEvent("download");
    await region(page).getByRole("button",{name:"Tải tài liệu · " + fileName}).click();
    const download = await downloadEvent;
    expect(download.suggestedFilename()).toBe(fileName);
    expect(await readFile((await download.path())!)).toEqual(speakingPdf);
    await input.fill("https://example.invalid/recording.mp3");
    await action(page,"Nộp bài").click();
    await expect(region(page).getByRole("alert")).toContainText("Nhập liên kết chia sẻ HTTPS");
    await expect(input).toHaveAttribute("aria-invalid","true");
    expect(writes).toEqual([]);
    await input.fill(firstDraft);
    const assignmentTab = page.getByRole("tab",{name:"Bài tập",exact:true});
    const learningTab = page.getByRole("tab",{name:"Học tập",exact:true});
    await assignmentTab.focus();
    await page.keyboard.press("Home");
    await expect(learningTab).toBeFocused();
    await expect(learningTab).toHaveAttribute("aria-selected","true");
    await expect(region(page)).toHaveCount(0);
    await page.keyboard.press("ArrowRight");
    await expect(assignmentTab).toBeFocused();
    await expect(assignmentTab).toHaveAttribute("aria-selected","true");
    await expect(input).toHaveValue(firstDraft);
    expect(writes).toEqual([]);
    await action(page,"Lưu nháp").click();
    await expect(region(page)).toContainText("Đang làm");
    await action(page,"Danh sách bài tập").click();
    await listItem.getByRole("button",{name:"Tiếp tục làm bài"}).click();
    await expect(input).toHaveValue(firstDraft);
    await input.fill(studentAnswer);
    await action(page,"Lưu nháp").click();
    await expect(region(page).getByRole("status")).toHaveText("Đã lưu bản nháp.");
    await expect(input).toHaveValue(studentAnswer);
    await screenshot(page,info,"editor");
    await action(page,"Nộp bài").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(title);
    await expect(dialog.getByRole("link",{name:"Kiểm tra liên kết bài làm trên Google Drive"})).toHaveAttribute("href",studentAnswer);
    await captureReview(page, info, "student-assignment-confirm", "viewport");
    await dialog.getByRole("button",{name:"Hủy",exact:true}).click();
    expect(writes).toEqual(["PUT","PUT"]);
    await action(page,"Nộp bài").click();
    await dialog.getByRole("button",{name:"Xác nhận nộp bài",exact:true}).evaluate(element => {
      (element as HTMLButtonElement).click();
      (element as HTMLButtonElement).click();
    });
    await expect(input).toHaveCount(0);
    await expect(region(page)).toContainText("Đã nộp");
    await expect(region(page).getByRole("link",{name:"Mở bài làm trên Google Drive"})).toHaveAttribute("href",studentAnswer);
    await expect(region(page).locator('time[datetime="' + finalTime + '"]')).toBeVisible();
    await expect(action(page,"Nộp bài")).toHaveCount(0);
    expect(writes).toEqual(["PUT","PUT","POST"]);
    await screenshot(page,info,"receipt");
    await action(page,"Danh sách bài tập").click();
    await expect(listItem).toContainText("Đã nộp");
    await listItem.getByRole("button",{name:"Xem bài đã nộp"}).click();
    await expect(region(page).getByRole("link",{name:"Mở bài làm trên Google Drive"})).toHaveAttribute("href",studentAnswer);
    await expect(region(page).locator('time[datetime="' + finalTime + '"]')).toBeVisible();
    expect(writes).toEqual(["PUT","PUT","POST"]);
    expect(paymentReads).toEqual([]);
    await assignmentTab.focus();
    await page.keyboard.press("End");
    const paymentTab = page.getByRole("tab",{name:"Học phí & Thanh toán",exact:true});
    await expect(paymentTab).toBeFocused();
    await expect(paymentTab).toHaveAttribute("aria-selected","true");
    await expect(fees.getByText("Đã xác nhận",{exact:true})).toBeVisible();
    await expect(fees.getByRole("button",{name:"Tải lại thanh toán"})).toHaveCount(0);
    await expect(region(page)).toHaveCount(0);
    await expect(page.getByRole("link",{name:"Mở bài làm trên Google Drive"})).toHaveCount(0);
    await page.getByRole("tab",{name:"Bài tập",exact:true}).click();
    await expect(region(page).locator('time[datetime="' + finalTime + '"]')).toBeVisible();
    await expect(fees).toHaveCount(0);
    expect(paymentReads).toEqual(["GET"]);
    expect(writes).toEqual(["PUT","PUT","POST"]);
  });

  test("an enrolled Student can open the Teacher document link and read an earlier text receipt", async ({page}) => {
    const {writes} = await openCourse(page);
    const documentLink = "https://docs.google.com/document/d/fixtureInstructions/edit";
    await page.route(url => url.pathname === collection + "/" + activity.id, route => route.fulfill({json:{
      assignment:{...activity, instructions:instructions + "\n\nTài liệu Google Drive: " + documentLink,submissionStatus:"SUBMITTED"},
      answer:"Previously submitted text.",driveUrl:null,submittedAt:finalTime,
    }}));
    await region(page).getByRole("article",{name:title}).getByRole("button",{name:"Mở bài tập"}).click();
    await expect(region(page).getByRole("link",{name:"Mở tài liệu của gia sư trên Google Drive"})).toHaveAttribute("href",documentLink);
    await expect(region(page)).toContainText("Previously submitted text.");
    await expect(region(page).getByRole("textbox")).toHaveCount(0);
    await expect(region(page).getByRole("link",{name:"Mở bài làm trên Google Drive"})).toHaveCount(0);
    expect(writes).toEqual([]);
  });

  test("overdue work keeps the Student's saved text read-only", async ({page}, info) => {
    const {writes} = await openCourse(page);
    const item = region(page).getByRole("article", {name:oldActivity.title,exact:true});
    await expect(item).toContainText("Quá hạn");
    await item.getByRole("button",{name:"Xem bài tập"}).click();
    await expect(region(page)).toContainText("My earlier draft.");
    await expect(region(page).getByRole("textbox")).toHaveCount(0);
    await expect(action(page,"Nộp bài")).toHaveCount(0);
    await screenshot(page,info,"overdue");
    expect(writes).toEqual([]);
  });

  test("deadline reached on the server never produces a submission receipt", async ({page}) => {
    const {writes} = await openCourse(page,"deadline");
    await region(page).getByRole("article",{name:title}).getByRole("button",{name:"Mở bài tập"}).click();
    await region(page).getByRole("textbox",{name:linkLabel}).fill(studentAnswer);
    await action(page,"Nộp bài").click();
    await page.getByRole("dialog").getByRole("button",{name:"Xác nhận nộp bài"}).click();
    await expect(region(page)).toContainText(/hết hạn|quá hạn/i);
    await expect(region(page)).not.toContainText("PRIVATE_FIXTURE_MESSAGE");
    await expect(region(page).locator('time[datetime="' + finalTime + '"]')).toHaveCount(0);
    expect(writes).toEqual(["POST"]);
  });

  for (const mode of ["empty","denied","pending"] as const) {
    test(mode + " enrollment or list state reveals no assignments or answer editor", async ({page}) => {
      const {reads,writes} = await openCourse(page,mode);
      if (mode === "denied") await expect(region(page).getByRole("alert")).toBeVisible();
      if (mode === "empty") await expect(region(page)).toContainText(/chưa có bài tập/i);
      if (mode === "pending") {
        await expect(region(page)).toContainText("Bài tập sẽ mở khi thanh toán được xác nhận");
        await expect(page.getByRole("region",{name:"Thanh toán khóa học",exact:true})).toHaveCount(0);
        expect(reads).toEqual([]);
      }
      await expect(region(page)).not.toContainText("PRIVATE_FIXTURE_MESSAGE");
      await expect(region(page).getByText(title)).toHaveCount(0);
      await expect(region(page).getByRole("textbox")).toHaveCount(0);
      expect(writes).toEqual([]);
    });
  }
});
