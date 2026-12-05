import { captureReview } from "../support/ui-review";
import { expect, test } from '@playwright/test';
import type { PublicCourse, PublicCourseDetail } from '../../src/features/course/public-courses';

const first: PublicCourse = {
 id:'9007199254740993',name:'Tiếng Anh hằng ngày',description:'Thực hành giao tiếp hằng ngày.',
 tuition:{amount:'1800000.00',currency:'VND'},category:{id:'11',name:'Giao tiếp'},
 teacher:{id:'21',fullName:'Gia sư An'},plannedStartDate:'2030-01-08',timezone:'Asia/Ho_Chi_Minh',sessionCount:12,enrollmentOpen:true,
};
const second: PublicCourse = {...first,id:'9007199254740994',name:'Tiếng Anh trong công việc',description:'Giao tiếp với đồng nghiệp.',category:{id:'12',name:'Công việc'},teacher:{id:'22',fullName:'Gia sư Bình'},tuition:{amount:'2000000.50',currency:'VND'},timezone:'Asia/Ho_Chi_Minh'};
const detail: PublicCourseDetail = {course:second,outline:{introduction:"Luyện giao tiếp trong các cuộc họp trực tuyến, từ lời chào đầu tiên đến lúc thống nhất kế hoạch với đồng nghiệp.",objectives:"Trình bày ý kiến và đặt câu hỏi làm rõ trong cuộc họp.",audience:"Người đi làm thường xuyên trao đổi với đồng nghiệp quốc tế.",requirements:"Có thể giới thiệu bản thân và hiểu câu hỏi đơn giản.",outcomes:"Tóm tắt quyết định và xác nhận các bước tiếp theo bằng tiếng Anh.",stages:[{title:"Cuộc họp",topics:[{title:"Đặt lịch",description:"Thống nhất thời gian."},{title:"Trao đổi ý kiến",description:"Đề xuất phương án và phản hồi ý kiến của đồng nghiệp."}]},{title:"Trình bày kế hoạch",topics:[{title:"Giới thiệu đề xuất",description:"Sắp xếp ý chính thành bài trình bày ngắn."}]}]},rules:[{id:'31',dayOfWeek:2,startTime:'09:00',endTime:'10:30'},{id:'32',dayOfWeek:7,startTime:'14:00',endTime:'15:00'}]};
const coursePage = (items: PublicCourse[],page=0,hasNext=false) => ({items,page,size:20,hasNext});
function fixturePage(url: URL, items: PublicCourse[]) {
 const page = Number(url.searchParams.get('page'));
 const category = url.searchParams.get('categoryId');
 const query = url.searchParams.get('q');
 const normal = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
 const matches = items.filter(course => (!category || category === course.category.id) &&
   (!query || normal(course.name).includes(normal(query))));
 return coursePage(matches.slice(page*20,page*20+20),page,matches.length>(page+1)*20);
}


test('closed enrollment is announced in the list and detail without a sign-in action',async({page})=>{
 const closed={...second,enrollmentOpen:false};
 await page.route('**/api/v1/public/courses?**',route=>route.fulfill({json:coursePage([closed])}));
 await page.route('**/api/v1/public/categories?**',route=>route.fulfill({json:{items:[],page:0,size:100,hasNext:false}}));
 await page.route('**/api/v1/public/courses/'+closed.id,route=>route.fulfill({json:{...detail,course:closed}}));
 await page.goto('/courses');
 const card=page.locator('main article').filter({hasText:closed.name});
 await expect(card).toContainText('Hiện không nhận đăng ký');
 await card.getByRole('link',{name:'Xem chi tiết '+closed.name}).click();
 const registration=page.getByRole('region',{name:'Đăng ký khóa học',exact:true});
 await expect(registration.getByText('Hiện không nhận đăng ký',{exact:true})).toBeVisible();
 await expect(registration.getByRole('link')).toHaveCount(0);
 if ((page.viewportSize()?.width ?? 0) < 600) {
   await expect(page.locator('summary').filter({hasText:'Điều hướng'})).toBeVisible();
 }
});

test('@ui-review catalog search, category filters, details and responsive public data are safe',async({page},info)=>{
 // Synthetic book cover so the review exercises a visible, decoded image.
 const cover = await page.evaluate(() => {
   const canvas = document.createElement('canvas');
   canvas.width = 320; canvas.height = 180;
   const ctx = canvas.getContext('2d')!;
   ctx.fillStyle = '#125642'; ctx.fillRect(0, 0, 320, 180);
   ctx.fillStyle = '#f7f7f4';
   for (const side of [-1, 1]) {
     ctx.beginPath(); ctx.moveTo(160 + side * 3, 60);
     ctx.quadraticCurveTo(160 + side * 30, 42, 160 + side * 65, 48);
     ctx.lineTo(160 + side * 65, 122);
     ctx.quadraticCurveTo(160 + side * 30, 116, 160 + side * 3, 136);
     ctx.closePath(); ctx.fill();
   }
   return canvas.toDataURL('image/png').split(',')[1];
 });
 const forbidden: string[]=[];
 await page.route('**/api/v1/**',route=>{
  const request=route.request();const url=new URL(request.url());const path=url.pathname;
  expect(request.method()).toBe('GET');expect(request.headers()['authorization']).toBeUndefined();
  if(path === '/api/v1/public/categories')return route.fulfill({json:{items:[first.category,second.category],page:0,size:100,hasNext:false}});
  if(path === '/api/v1/public/courses')return route.fulfill({json:fixturePage(url,[first,{...second,hasCover:true}])});
  if(path === `/api/v1/public/courses/${second.id}/cover`)return route.fulfill({contentType:'image/png',body:Buffer.from(cover,'base64')});
  if(path === `/api/v1/public/courses/${second.id}`)return route.fulfill({json:{...detail,course:{...second,hasCover:true}}});
  forbidden.push(path);return route.abort();
 });
 await page.goto('/');
 await expect(page.getByRole('heading',{name:first.name,exact:true})).toBeVisible();
 await expect(page.getByRole('heading',{name:/Theo dõi đăng ký khóa học/})).toBeVisible();
 await captureReview(page, info, 'landing');
 await page.goto('/courses');
 await expect(page.getByRole('banner')).toBeVisible();
 await expect(page.getByRole('heading',{name:/Tìm khóa học/})).toBeVisible();
 await expect(page.locator('main article')).toHaveCount(2);
 await expect(page.getByText('Gia sư An',{exact:true})).toBeVisible();
 await expect(page.locator('article').filter({hasText:first.name}).getByText(first.category.name,{exact:true}).last()).toBeVisible();
 await expect(page.getByText('1.800.000 ₫',{exact:true})).toBeVisible();
 await expect.poll(()=>page.getByAltText(`Ảnh bìa: ${second.name}`).evaluate(el=>(el as HTMLImageElement).naturalWidth)).toBe(320);
 await page.getByLabel('Tìm khóa học',{exact:true}).fill('hang ngay');
 await expect(page.locator('main article')).toHaveCount(1);
 await page.getByRole('combobox',{name:'Danh mục',exact:true}).selectOption('12');
 await expect(page.getByRole('heading',{name:'Không tìm thấy khóa học phù hợp'})).toBeVisible();
 await page.getByRole('button',{name:'Đặt lại tìm kiếm'}).click();
 await page.getByRole('combobox',{name:'Danh mục',exact:true}).selectOption('12');
 await expect(page.locator('main article')).toHaveCount(1);
 await page.getByRole('button',{name:'Xóa bộ lọc'}).click();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:`test-results/courses-${info.project.name}.png`,fullPage:true});
 await page.getByRole('link',{name:`Xem chi tiết ${second.name}`,exact:true}).click();
 await expect(page).toHaveURL(new RegExp(`/courses/${second.id}$`));
 await page.reload();
 await expect(page.getByRole('heading',{level:1,name:second.name,exact:true})).toBeVisible();
 await expect.poll(()=>page.getByAltText(`Ảnh bìa: ${second.name}`).evaluate(el=>(el as HTMLImageElement).naturalWidth)).toBe(320);
 const card=page.locator('#hoc-phi');
 await expect(card.getByText('2.000.000,50 ₫',{exact:true})).toBeVisible();
 await expect(card).toContainText(second.category.name);
 await expect(card).toContainText(second.teacher.fullName);
 await expect(page.getByText('Thứ 3 · 09:00–10:30',{exact:true})).toBeVisible();
 await expect(page.getByText('Chủ nhật · 14:00–15:00',{exact:true})).toBeVisible();
 await expect(page.locator('#chi-tiet').getByText('Giờ Việt Nam',{exact:true})).toBeVisible();
 await expect(page.getByText('Asia/Ho_Chi_Minh')).toHaveCount(0);
 await expect(card.getByText('12 buổi',{exact:true})).toBeVisible();
 await expect(card.getByText('08/01/2030',{exact:true})).toBeVisible();
 await expect(card.getByRole('link',{name:'Đăng ký khóa học',exact:true})).toHaveAttribute('href',`/login?next=${encodeURIComponent('/student/dashboard/courses/'+second.id+'/checkout')}`);
 await expect(page.locator('a[href*="meet.google"]')).toHaveCount(0);
 await expect(page.getByText(/Dữ liệu mẫu|Dữ liệu minh họa/)).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.getByRole('link',{name:'Lộ trình',exact:true}).click();
 await expect(page.getByText('Thống nhất thời gian.',{exact:true})).toBeHidden();
 const roadmap=page.locator('#lo-trinh');
 await expect(roadmap.getByRole('heading',{name:/Cuộc họp/})).toBeVisible();
 await roadmap.locator('summary').filter({hasText:'Đặt lịch'}).click();
 await expect(page.getByText('Thống nhất thời gian.',{exact:true})).toBeVisible();
 await captureReview(page, info, 'course-detail');
 await page.screenshot({path:`test-results/course-detail-${info.project.name}.png`,fullPage:true});
 await page.getByRole('navigation',{name:'Đường dẫn'}).getByRole('link',{name:'Khám phá khóa học',exact:true}).click();
 await expect(page).toHaveURL(/\/courses$/);expect(forbidden).toEqual([]);
 await page.goto('/courses/not-a-course');
 await expect(page.getByRole('heading',{name:/Không tìm thấy/})).toBeVisible();
});

test('Student dashboard discovers courses from sidebar and empty enrollments without changing calendar',async({page})=>{
 await page.route('**/api/v1/**',route=>{
  const url=new URL(route.request().url());const path=url.pathname;
  if(path === '/api/v1/public/categories')return route.fulfill({json:{items:[first.category,second.category],page:0,size:100,hasNext:false}});
  if(path === '/api/v1/public/courses')return route.fulfill({json:fixturePage(url,[first,second])});
  if(path.endsWith('/csrf'))return route.fulfill({json:{token:'test-csrf'}});
  if(path === `/api/v1/public/courses/${second.id}`)return route.fulfill({json:detail});
  if(path.endsWith('/login')||path.endsWith('/refresh'))return route.fulfill({json:{accessToken:'test-access',tokenType:'Bearer'}});
  if(path.endsWith('/users/me'))return route.fulfill({json:{id:'1',role:'STUDENT',emailVerified:false}});
  if(path.endsWith('/profile'))return route.fulfill({json:{fullName:'Học viên kiểm thử',email:'student@example.test'}});
  if(path.endsWith('/student/calendar/sessions'))return route.fulfill({json:{items:[],page:0,size:100,hasNext:false}});
  return route.abort();
 });
 await page.goto('/login');await page.getByLabel('Email',{exact:true}).fill('student@example.test');await page.getByLabel('Mật khẩu',{exact:true}).fill('password');await page.getByLabel('Ghi nhớ đăng nhập').check();await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();
 await expect(page).toHaveURL(/\/student\/dashboard$/);
 const toggle=page.locator('[data-dashboard-toggle]');
 await expect(toggle).toBeAttached();
 if(await toggle.isVisible() && await toggle.getAttribute('aria-expanded')==='false')await toggle.click();
 await page.getByRole('navigation',{name:'Điều hướng học viên'}).getByRole('link',{name:'Khám phá khóa học',exact:true}).click();
 await expect(page).toHaveURL(/\/student\/dashboard\/courses$/);
 await expect(page.getByRole('navigation',{name:'Điều hướng chính',includeHidden:true})).toHaveCount(0);
 await expect(page.getByRole('contentinfo')).toHaveCount(0);
 await page.getByRole('combobox',{name:'Danh mục',exact:true}).selectOption('12');
 await expect(page.locator('main article').filter({hasText:second.name})).toHaveCount(1);
 await page.getByRole('link',{name:`Xem chi tiết ${second.name}`}).click();
 await expect(page).toHaveURL(new RegExp(`/student/dashboard/courses/${second.id}$`));
 await page.reload();
 await expect(page.getByRole('link',{name:'Đăng ký khóa học',exact:true})).toBeVisible();
 await expect(page.getByText('Thứ 3 · 09:00–10:30',{exact:true})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.goBack();
 await expect(page.getByRole('main').getByRole('heading',{name:'Khám phá khóa học',exact:true})).toBeVisible();
 await expect(page.getByRole('combobox',{name:'Danh mục',exact:true})).toHaveValue('12');
 await page.goForward();
 await expect(page.getByRole('heading',{name:second.name,exact:true})).toBeVisible();
 if(await toggle.isVisible() && await toggle.getAttribute('aria-expanded')==='false')await toggle.click();
 await page.getByRole('navigation',{name:'Điều hướng học viên',exact:true}).getByRole('link',{name:'Lịch học',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Lịch học của tôi',exact:true})).toBeVisible();
 await expect(page.getByText('Chưa có buổi học trong kỳ lịch này.',{exact:false})).toBeVisible();
 if(await toggle.isVisible() && await toggle.getAttribute('aria-expanded')==='false')await toggle.click();
 await page.getByRole('navigation',{name:'Điều hướng học viên'}).getByRole('link',{name:'Khám phá khóa học',exact:true}).click();
 await expect(page).toHaveURL(/\/student\/dashboard\/courses$/);
});
test('public list paginates using backend hasNext and searches beyond the current page',async({page},info)=>{
 const pages: string[]=[];
 const originals=[first,...Array.from({length:19},(_,index)=>({...first,id:String(index+1),name:`Luyện nói ${index+1}`})),second];
 await page.route('**/api/v1/public/categories?*',route=>route.fulfill({json:{items:[first.category,second.category],page:0,size:100,hasNext:false}}));
 await page.route('**/api/v1/public/courses?*',route=>{
  const url=new URL(route.request().url());
  if(!url.searchParams.has('q'))pages.push(url.searchParams.get('page')!);
  expect(url.searchParams.get('size')).toBe('20');
  return route.fulfill({json:fixturePage(url,originals)});
 });
 await page.goto('/courses');
 await expect(page.getByRole('heading',{name:first.name,exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Trang trước',exact:true})).toBeDisabled();
 await page.getByRole('button',{name:'Trang sau',exact:true}).click();
 await expect(page.getByRole('heading',{name:second.name,exact:true})).toBeVisible();
 await expect(page.getByRole('heading',{name:first.name,exact:true})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Trang sau',exact:true})).toBeDisabled();
 await page.getByRole('button',{name:'Trang trước',exact:true}).click();
 await expect(page.getByRole('heading',{name:first.name,exact:true})).toBeVisible();
 expect(pages).toEqual(['0','1','0']);
 // This result was absent from the first unfiltered page.
 const filter=page.getByRole('searchbox',{name:'Tìm khóa học'});
 await filter.fill('cong viec');
 await expect(filter).toBeFocused();
 await expect(page.getByRole('heading',{name:second.name,exact:true})).toBeVisible();
 await expect(page.locator('main article')).toHaveCount(1);
 await expect(page).toHaveURL(/q=cong\+viec$/);
 await page.getByRole('combobox',{name:'Danh mục',exact:true}).selectOption('12');
 await expect(page.getByRole('heading',{name:second.name,exact:true})).toBeVisible();
 await expect(page).toHaveURL(/q=cong\+viec&category=12$/);
 await page.reload();
 await expect(filter).toHaveValue('cong viec');
 await expect(page.getByRole('heading',{name:second.name,exact:true})).toBeVisible();
 await captureReview(page, info, 'catalog-search');
});
test('empty public list never substitutes sample Courses',async({page})=>{
 await page.route('**/api/v1/public/courses?*',route=>route.fulfill({json:coursePage([])}));
 await page.goto('/courses');
 await expect(page.getByRole('heading',{name:'Chưa có khóa học được công khai.'})).toBeVisible();
 await expect(page.locator('main article')).toHaveCount(0);
 await expect(page.getByRole('navigation',{name:'Phân trang khóa học'})).toHaveCount(0);
});
test('list failure is safe and retries only on explicit action',async({page})=>{
 let calls=0;
 await page.route('**/api/v1/public/categories?*',route=>route.fulfill({json:{items:[first.category],page:0,size:100,hasNext:false}}));
 await page.route('**/api/v1/public/courses?*',route=>++calls===1?route.fulfill({status:503,json:{code:'COURSE_UNAVAILABLE',message:'private database diagnostic'}}):route.fulfill({json:coursePage([first])}));
 await page.goto('/courses');
 const courseAlert=page.getByRole('main').getByRole('alert').filter({hasText:/^Chưa thể tải khóa học\. Vui lòng thử lại\.$/});
 await expect(courseAlert).toBeVisible();
 await expect(page.getByRole('option',{name:first.category.name})).toBeAttached();
 await expect(page.getByText('private database diagnostic')).toHaveCount(0);
 await expect(page.locator('main article')).toHaveCount(0);expect(calls).toBe(1);
 await page.getByRole('button',{name:'Thử lại',exact:true}).click();
 await expect(page.getByRole('heading',{name:first.name,exact:true})).toBeVisible();expect(calls).toBe(2);
 await expect(courseAlert).toHaveCount(0);
});
test('unknown and non-public Course IDs show the same safe missing state',async({page})=>{
 await page.route('**/api/v1/public/courses/*',route=>route.fulfill({status:404,json:{code:'COURSE_NOT_FOUND',message:'Course request could not be completed.'}}));
 for(const id of ['99','100']) {
  await page.goto(`/courses/${id}`);
  await expect(page.getByRole('heading',{name:'Không tìm thấy khóa học',exact:true})).toBeVisible();
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('Khóa học không tồn tại hoặc chưa được công khai.');
  await expect(page.getByRole('link',{name:'Đăng ký khóa học',exact:true})).toHaveCount(0);
 }
});
test('detail retries transient failures and handles missing weekly rules',async({page})=>{
 let calls=0;
 let allowRetry=false;
 await page.route('**/api/v1/public/courses/*',route=>{
  calls++;
  return allowRetry ? route.fulfill({json:{course:first,rules:[],outline:{...detail.outline,stages:[{title:'Giai đoạn mở đầu',topics:[]}]}}}) : route.abort();
 });
 await page.goto(`/courses/${first.id}`);
 await expect(page.getByRole('heading',{name:'Chưa thể tải khóa học',exact:true})).toBeVisible();expect(calls).toBe(1);
 allowRetry=true;
 await page.getByRole('button',{name:'Thử lại',exact:true}).click();
 await expect(page.getByRole('heading',{name:first.name,exact:true})).toBeVisible();
 await expect(page.getByRole('heading',{name:'Giai đoạn mở đầu',exact:true})).toBeVisible();
 await expect(page.getByText('Chưa có chủ đề cho giai đoạn này.',{exact:true})).toBeVisible();
 await expect(page.getByText('Chưa có lịch học hằng tuần.',{exact:true})).toBeVisible();expect(calls).toBe(2);
});
test('loading state remains visible until public data arrives',async({page})=>{
 let release!: ()=>void;const gate=new Promise<void>(resolve=>{release=resolve;});
 await page.route('**/api/v1/public/courses?*',async route=>{await gate;await route.fulfill({json:coursePage([first])});});
 await page.goto('/courses');
 try { await expect(page.getByRole('status').filter({hasText:'Đang tải khóa học…'})).toBeVisible(); }
 finally { release(); }
 await expect(page.getByRole('heading',{name:first.name,exact:true})).toBeVisible();
});

test('active categories remain available without published courses',async({page})=>{
 await page.route('**/api/v1/public/categories?*',r=>r.fulfill({json:{items:[{id:'45',name:'Danh mục độc lập'}],page:0,size:100,hasNext:false}}));
 const reads:string[]=[];
 await page.route('**/api/v1/public/courses?*',r=>{reads.push(r.request().url());return r.fulfill({json:coursePage([])});});
 await page.goto('/');
 await expect(page.getByRole('link',{name:'Danh mục độc lập',exact:true})).toHaveAttribute('href','/courses?category=45');
 await page.getByRole('link',{name:'Danh mục độc lập',exact:true}).click();
 await expect(page.getByLabel('Danh mục',{exact:true})).toHaveValue('45');
 await expect.poll(()=>reads.some(url=>new URL(url).searchParams.get('categoryId')==='45')).toBe(true);
 await expect(page.getByRole('option',{name:'Danh mục độc lập'})).toHaveCount(1);
 await expect(page.getByRole('heading',{name:'Chưa có khóa học trong danh mục này.'})).toBeVisible();
});
