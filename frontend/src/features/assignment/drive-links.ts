const driveFile = /^\/file\/(?:u\/\d+\/)?d\/[\w-]+(?:\/(?:view|edit|preview))?\/?$/;
const driveFolder = /^\/drive\/(?:u\/\d+\/)?folders\/[\w-]+\/?$/;
const googleDoc = /^\/(?:document|spreadsheets|presentation)\/(?:u\/\d+\/)?d\/[\w-]+(?:\/(?:edit|view|preview|present))?\/?$/;
const shareParams: Record<string, RegExp> = {
  usp: /^(?:sharing|drive_link|drivesdk)$/, resourcekey: /^[\w-]+$/, id: /^[\w-]+$/,
  gid: /^\d+$/, tab: /^[\w.-]+$/, ouid: /^\d+$/, rtpof: /^(?:true|false)$/, sd: /^(?:true|false)$/,
};

export function safeDriveUrl(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const link = value.trim();
  if (link.length > 2048 || /[\s\\%]/.test(link)) return null;
  // Match the raw path and authority so browser URL normalization cannot change what was validated.
  const parts = /^https:\/\/(drive\.google\.com|docs\.google\.com)(\/[^?#]*)(?:\?([^#]+))?(?:#(.+))?$/i.exec(link);
  if (!parts) return null;
  const [, host, path, query, fragment] = parts;
  const docs = host.toLowerCase() === "docs.google.com";
  const open = !docs && path === "/open";
  if (docs ? !googleDoc.test(path) : !open && !driveFile.test(path) && !driveFolder.test(path)) return null;
  if (fragment !== undefined && (!docs || !/^(?:gid|tab|heading|slide)=[\w.-]+$/.test(fragment))) return null;
  const seen = new Set<string>();
  for (const pair of query?.split("&") ?? []) {
    const match = /^([a-z]+)=([\w.-]+)$/.exec(pair);
    if (!match) return null;
    const [, key, param] = match;
    if (!Object.hasOwn(shareParams, key) || !shareParams[key].test(param) || seen.has(key)) return null;
    seen.add(key);
  }
  return seen.has("id") === open ? link : null;
}

const documentLabel = "Tài liệu Google Drive: ";

export function splitDocumentInstructions(value: string | null | undefined) {
  const text = value ?? "";
  const lastLine = text.slice(text.lastIndexOf("\n") + 1);
  const url = lastLine.startsWith(documentLabel) ? safeDriveUrl(lastLine.slice(documentLabel.length)) : null;
  return {text: url ? text.slice(0, text.length - lastLine.length).trimEnd() : text, url};
}

export function formatDocumentInstructions(text: string, url: string) {
  return [text.trim(), url.trim() && documentLabel + url.trim()].filter(Boolean).join("\n\n");
}
