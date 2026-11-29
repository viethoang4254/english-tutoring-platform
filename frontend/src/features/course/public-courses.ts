export type PublicCourse = {
  id: string; name: string; description: string; hasCover?: boolean;
  tuition: {amount: string; currency: string};
  category: {id: string; name: string}; teacher: {id: string; fullName: string};
  plannedStartDate: string; timezone: string; sessionCount: number; enrollmentOpen?: boolean;
};
export type PublicCoursePage = {items: PublicCourse[]; page: number; size: number; hasNext: boolean};
export type PublicCourseDetail = {outline?:import("./course-outline").CourseOutline;course: PublicCourse; rules: {id: string; dayOfWeek: number; startTime: string; endTime: string}[]};
export function tuitionLabel(amount: string, exact = false) {
  const [whole, fraction = '00'] = amount.split('.');
  if (exact) return `${BigInt(whole).toLocaleString('vi-VN')}${/[1-9]/.test(fraction) ? ',' + fraction.padEnd(2,'0') : ''} ₫`;
  const dong = BigInt(whole) + (fraction[0] >= '5' ? BigInt(1) : BigInt(0));
  return `${new Intl.NumberFormat('vi-VN').format(dong)} ₫`;
}
export function courseDate(value: string) { return value.split('-').reverse().join('/'); }
export const courseTimeZoneLabel = (zone: string) => zone === "Asia/Ho_Chi_Minh" ? "Giờ Việt Nam" : zone;
export const enrollmentStatus = (open: boolean | undefined) => open === true ? "Đang nhận đăng ký" : "Hiện không nhận đăng ký";
export function searchText(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().trim();
}
