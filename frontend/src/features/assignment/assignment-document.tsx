"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { apiRequest, ApiRequestError } from "../../lib/api";
import { type Session } from "../auth/browser-api";
import { useSession } from "../auth/session-provider";
import { privateRequest, read } from "../receiving/receiving";

const pdf = "application/pdf";
const docx = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const sizeLimit = 5 * 1024 * 1024;
export const documentAccept = ".pdf,.docx";
export type AssignmentDocument = {id: string; fileName: string; fileSize: number; contentType: typeof pdf | typeof docx};

export function validDocument(doc: AssignmentDocument | undefined): doc is AssignmentDocument {
  return !!doc && typeof doc.id === "string" && /^[1-9]\d*$/.test(doc.id) && typeof doc.fileName === "string" &&
    !!doc.fileName.trim() && Number.isSafeInteger(doc.fileSize) && doc.fileSize > 0 &&
    (doc.contentType === pdf || doc.contentType === docx);
}

export function uploadError(file: File) {
  if (file.size === 0 || file.size > sizeLimit) return "Chọn tệp PDF hoặc DOCX không rỗng, tối đa 5 MiB.";
  if (!/\.(pdf|docx)$/i.test(file.name)) return "Tài liệu phải là tệp PDF hoặc DOCX.";
}

export function useAssignmentDocuments(path: string, session: Session, enabled = true) {
  const query = useQuery({
    queryKey: ["assignmentDocuments", session.account.id, path], enabled, retry: false, gcTime: 0,
    queryFn: async ({signal}) => {
      const files = await read<AssignmentDocument[]>(session.accessToken, path, signal);
      if (!Array.isArray(files) || !files.every(validDocument)) throw new Error("Invalid assignment documents");
      return files;
    },
  });
  const {clearSession} = useSession();
  useEffect(() => {
    if (query.error instanceof ApiRequestError && query.error.status === 401) clearSession();
  }, [query.error, clearSession]);
  return query;
}

export function AssignmentDocuments({path, session, renderFile}: {
  path: string; session: Session;
  renderFile?: (file: AssignmentDocument, downloading: boolean) => ReactNode;
}) {
  const documents = useAssignmentDocuments(path, session);
  const {clearSession} = useSession();
  const pending = useRef<AbortController | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [error, setError] = useState("");
  useEffect(() => () => { pending.current?.abort(); }, [path, session.accessToken]);

  async function download(file: AssignmentDocument) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setDownloading(file.id); setError("");
    try {
      const blob = await apiRequest(path + "/" + file.id, privateRequest(session.accessToken, controller.signal), "application/octet-stream");
      if (controller.signal.aborted) return;
      if (!blob.size || blob.size !== file.fileSize) throw new Error("Incomplete document");
      const url = URL.createObjectURL(blob);
      try {
        const anchor = document.createElement("a");
        anchor.href = url; anchor.download = file.fileName; anchor.click();
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        if (cause instanceof ApiRequestError && cause.status === 401) clearSession();
        else setError("Không tải được tài liệu. Hãy kiểm tra lại quyền truy cập và thử lại.");
      }
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setDownloading(null);
    }
  }

  if (documents.isPending) return <p role="status">Đang tải danh sách tài liệu…</p>;
  if (documents.isError) return <p role="alert">Chưa tải được danh sách tài liệu. <button type="button" onClick={() => void documents.refetch()}>Thử lại</button></p>;
  if (!documents.data.length) return null;
  return <div aria-label="Tài liệu bài tập">
    {documents.data.map(file => <button key={file.id} type="button" className="ui-button ui-button-secondary" disabled={!!downloading}
      aria-label={`${downloading === file.id ? "Đang tải" : "Tải tài liệu"} · ${file.fileName}`} onClick={() => void download(file)}>
      {renderFile ? renderFile(file, downloading === file.id) : `${downloading === file.id ? "Đang tải" : "Tải tài liệu"} · ${file.fileName}`}
    </button>)}
    {error && <p role="alert">{error}</p>}
  </div>;
}
