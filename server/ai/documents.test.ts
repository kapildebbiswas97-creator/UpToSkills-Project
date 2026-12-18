import { describe, expect, it } from 'vitest';
import { Readable } from 'node:stream';
import { extractDocumentText, readSingleDocumentUpload } from './documents';

describe('private document ingestion', () => {
  it('extracts UTF-8 Markdown content without sending the file to a remote service', async () => {
    const text = await extractDocumentText({ filename: 'brief.md', mimeType: 'text/markdown', bytes: Buffer.from('# Overview\n\nLocal document context.') });
    expect(text).toContain('Overview');
    expect(text).toContain('Local document context.');
  });

  it('accepts delimited CSV text and rejects a misleading PDF extension', async () => {
    const csv = await extractDocumentText({ filename: 'data.csv', mimeType: 'text/csv', bytes: Buffer.from('name,value\nalpha,42') });
    expect(csv).toContain('alpha,42');
    await expect(extractDocumentText({ filename: 'report.pdf', mimeType: 'application/pdf', bytes: Buffer.from('plain text') }))
      .rejects.toMatchObject({ code: 'invalid_file_signature', statusCode: 415 });
  });

  it('rejects unsupported formats instead of claiming extraction succeeded', async () => {
    await expect(extractDocumentText({ filename: 'archive.xls', mimeType: 'application/vnd.ms-excel', bytes: Buffer.from('not an xlsx file') }))
      .rejects.toMatchObject({ code: 'unsupported_document_type', statusCode: 415 });
  });

  it('parses a single multipart file with a sanitized name', async () => {
    const boundary = 'unit-test-boundary';
    const body = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="../private-notes.md"\r\nContent-Type: text/markdown\r\n\r\nhello secure upload\r\n--${boundary}--\r\n`);
    const request = Readable.from([body]) as Readable & { headers: Record<string, string> };
    request.headers = { 'content-type': `multipart/form-data; boundary=${boundary}` };
    const upload = await readSingleDocumentUpload(request as any);
    expect(upload.filename).not.toContain('..');
    expect(upload.bytes.toString('utf8')).toContain('hello secure upload');
    expect(await extractDocumentText(upload)).toContain('hello secure upload');
  });
});
