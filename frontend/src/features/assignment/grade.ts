export type Grade = { score: number | null; feedback: string | null; gradedAt: string };

export function validGrade(value: Grade | null | undefined, maximum: number): value is Grade {
  return !!value && Number.isFinite(Date.parse(value.gradedAt)) &&
    (value.score === null || (Number.isFinite(value.score) && value.score >= 0 && value.score <= maximum)) &&
    (value.feedback === null || typeof value.feedback === "string");
}
