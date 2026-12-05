import test from "node:test";
import assert from "node:assert/strict";
import { formatDocumentInstructions, safeDriveUrl, splitDocumentInstructions } from "../src/features/assignment/drive-links.ts";

test("Drive sharing links preserve the file, folder, document and access parameters", () => {
  for (const url of [
    "https://drive.google.com/file/d/audioFixture/view?usp=sharing&resourcekey=file_key",
    "https://drive.google.com/drive/u/0/folders/videoFixture",
    "https://drive.google.com/open?id=abc-123",
    "https://docs.google.com/document/d/myDoc/edit?tab=t.0",
    "https://docs.google.com/spreadsheets/d/mySheet/edit#gid=42",
    "https://docs.google.com/presentation/d/mySlides/present#slide=id.2",
  ]) assert.equal(safeDriveUrl(url), url);
});

test("only recognized sharing routes become clickable", () => {
  for (const url of [
    "http://drive.google.com/file/d/a/view", "https://drive.google.com.example.invalid/file/d/a/view",
    "https://example.invalid@drive.google.com/file/d/a/view", "https://drive.google.com:1234/file/d/a/view",
    "https://drive.google.com/open", "https://docs.google.com/document/d/a/edit?access_token=private",
    "https://drive.google.com/file/d/a/../view", "https://drive.google.com/open?id=a&id=b",
    "https://drive.google.com/redirect?url=https://example.invalid", "My earlier answer.",
  ]) assert.equal(safeDriveUrl(url), null);
});

test("optional Teacher link and multiline instructions round-trip, while existing prose stays intact", () => {
  const text = "Ghi âm hai phút.\nNêu sở thích của bạn.";
  const url = "https://docs.google.com/document/d/fixture/edit";
  assert.deepEqual(splitDocumentInstructions(formatDocumentInstructions(text, url)), {text, url});
  assert.equal(formatDocumentInstructions(text, ""), text);
  assert.deepEqual(splitDocumentInstructions(formatDocumentInstructions("", url)), {text:"",url});
  const legacy = text + "\nTài liệu Google Drive: https://example.invalid/file";
  assert.deepEqual(splitDocumentInstructions(legacy), {text:legacy, url:null});
});
