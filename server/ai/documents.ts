import type { IncomingMessage } from 'node:http';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
import { spawn } from 'node:child_process';
import Busboy from 'busboy';
import { imageSize } from 'image-size';
import { createWorker } from 'tesseract.js';
import { parseOffice, type SupportedFileType } from 'officeparser';

export const MAX_DOCUMENT_BYTES = 8 * 1024 * 1024;
export const MAX_DOCUMENT_TEXT_CHARS = 100_000;
const MAX_ZIP_UNCOMPRESSED_BYTES = 32 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 40_000_000;
const PARSE_TIMEOUT_MS = 45_000;

export interface UploadedDocument {
  filename: string;
  mimeType: string;
  bytes: Buffer;
}

export class DocumentProcessingError extends Error {
  constructor(message: string, public readonly statusCode = 422, public readonly code = 'document_processing_failed') {
    super(message);
    this.name = 'DocumentProcessingError';
  }
}

const SUPPORTED_EXTENSIONS = new Set(['pdf', 'doc', 'docx', 'xlsx', 'ppt', 'pptx', 'txt', 'md', 'csv', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'tif', 'tiff']);

function cleanFilename(value: string): string {
  return path.basename(value).replace(/[\u0000-\u001f\u007f]/g, '').replace(/[<>:"/\\|?*]/g, '_').slice(0, 180) || 'uploaded-document';
}

export function readSingleDocumentUpload(req: IncomingMessage): Promise<UploadedDocument> {
  return new Promise((resolve, reject) => {
    let upload: UploadedDocument | null = null;
    let fileCount = 0;
    let settled = false;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    let parser: ReturnType<typeof Busboy>;
    try {
      parser = Busboy({ headers: req.headers, limits: { fileSize: MAX_DOCUMENT_BYTES, files: 1, fields: 0, parts: 1, fieldNameSize: 100 } });
    } catch {
      fail(new DocumentProcessingError('A valid multipart file upload is required.', 400, 'invalid_upload'));
      return;
    }
    parser.on('file', (_field, stream, info) => {
      fileCount += 1;
      if (fileCount > 1) {
        stream.resume();
        fail(new DocumentProcessingError('Upload one document at a time.', 400, 'multiple_files'));
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      stream.on('limit', () => fail(new DocumentProcessingError('Documents must be 8 MB or smaller.', 413, 'document_too_large')));
      stream.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size <= MAX_DOCUMENT_BYTES) chunks.push(chunk);
      });
      stream.on('end', () => {
        if (!settled) upload = { filename: cleanFilename(info.filename || ''), mimeType: (info.mimeType || '').toLowerCase(), bytes: Buffer.concat(chunks) };
      });
    });
    parser.on('filesLimit', () => fail(new DocumentProcessingError('Upload one document at a time.', 400, 'multiple_files')));
    parser.on('fieldsLimit', () => fail(new DocumentProcessingError('Unexpected upload fields.', 400, 'invalid_upload')));
    parser.on('error', () => fail(new DocumentProcessingError('The document upload could not be read.', 400, 'invalid_upload')));
    parser.on('finish', () => {
      if (settled) return;
      if (!upload || fileCount !== 1 || upload.bytes.length === 0) return fail(new DocumentProcessingError('Choose a non-empty document to upload.', 400, 'empty_document'));
      settled = true;
      resolve(upload);
    });
    let requestBytes = 0;
    req.on('data', (chunk: Buffer | string) => {
      requestBytes += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(chunk);
      if (requestBytes > MAX_DOCUMENT_BYTES + 64 * 1024 && !settled) {
        req.unpipe(parser);
        parser.destroy();
        fail(new DocumentProcessingError('The multipart upload is larger than the 8 MB document limit.', 413, 'document_too_large'));
        req.resume();
      }
    });
    req.on('aborted', () => fail(new DocumentProcessingError('The upload was interrupted.', 400, 'upload_aborted')));
    req.pipe(parser);
  });
}

function fileExtension(filename: string): string {
  return path.extname(filename).slice(1).toLowerCase();
}

function hasSignature(extension: string, bytes: Buffer): boolean {
  if (extension === 'pdf') return bytes.subarray(0, 5).toString('ascii') === '%PDF-';
  if (['docx', 'xlsx', 'pptx'].includes(extension)) return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (['doc', 'ppt'].includes(extension)) return bytes.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
  if (['jpg', 'jpeg'].includes(extension)) return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (extension === 'png') return bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (extension === 'gif') return bytes.subarray(0, 3).toString('ascii') === 'GIF';
  if (extension === 'webp') return bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP';
  if (extension === 'tif' || extension === 'tiff') return ['II*\u0000', 'MM\u0000*'].includes(bytes.subarray(0, 4).toString('latin1'));
  return ['txt', 'md', 'csv'].includes(extension) && !bytes.includes(0);
}

function tesseractPaths() {
  const root = process.cwd();
  return {
    workerPath: path.resolve(root, 'node_modules/tesseract.js/src/worker-script/node/index.js'),
    corePath: path.resolve(root, 'node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js'),
    langPath: path.resolve(root, 'node_modules/@tesseract.js-data/eng/4.0.0_best_int'),
    gzip: true
  };
}

async function extractImageText(bytes: Buffer): Promise<string> {
  let dimensions: { width: number; height: number } | undefined;
  try { dimensions = imageSize(bytes); } catch { /* Report the format error below. */ }
  if (!dimensions?.width || !dimensions.height) throw new DocumentProcessingError('The image format or dimensions are invalid.');
  if (dimensions.width * dimensions.height > MAX_IMAGE_PIXELS) throw new DocumentProcessingError('Images are limited to 40 megapixels.', 413, 'image_too_large');
  let worker: Awaited<ReturnType<typeof createWorker>> | undefined;
  try {
    worker = await createWorker('eng', 1, tesseractPaths());
    const result = await worker.recognize(bytes);
    return result.data.text;
  } catch {
    throw new DocumentProcessingError('Local OCR could not process this image. Verify the image and OCR runtime.');
  } finally {
    await worker?.terminate();
  }
}

export async function extractDocumentText(upload: UploadedDocument): Promise<string> {
  const extension = fileExtension(upload.filename);
  if (!SUPPORTED_EXTENSIONS.has(extension)) throw new DocumentProcessingError(`Unsupported document type: .${extension || '(none)'}.`, 415, 'unsupported_document_type');
  if (!hasSignature(extension, upload.bytes)) throw new DocumentProcessingError('The file contents do not match its filename or the file is damaged.', 415, 'invalid_file_signature');
  if (['txt', 'md', 'csv'].includes(extension)) {
    const decoded = new TextDecoder('utf-8', { fatal: true });
    let text: string;
    try { text = decoded.decode(upload.bytes); } catch { throw new DocumentProcessingError('Text documents must use valid UTF-8 encoding.'); }
    return text.slice(0, MAX_DOCUMENT_TEXT_CHARS).trim();
  }
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'tif', 'tiff'].includes(extension)) {
    const text = (await extractImageText(upload.bytes)).slice(0, MAX_DOCUMENT_TEXT_CHARS).trim();
    if (!text) throw new DocumentProcessingError('No readable text was detected in this image.');
    return text;
  }

  const officeTypes: Record<string, SupportedFileType> = { pdf: 'pdf', docx: 'docx', xlsx: 'xlsx', pptx: 'pptx' };
  const fileType = officeTypes[extension];
  if (!fileType && !['doc', 'ppt'].includes(extension)) throw new DocumentProcessingError(`.${extension} requires an Office converter which is not supported.`, 415, 'unsupported_document_type');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PARSE_TIMEOUT_MS);
  try {
    let bytes = upload.bytes;
    let type: SupportedFileType = fileType || 'pdf';
    if (!fileType) {
      const soffice = process.env.LIBREOFFICE_PATH || 'soffice';
      const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'uptoskills-document-'));
      try {
        const inputPath = path.join(temporaryDirectory, `source.${extension}`);
        const outputPath = path.join(temporaryDirectory, 'source.pdf');
        await fs.writeFile(inputPath, upload.bytes, { flag: 'wx', mode: 0o600 });
        await new Promise<void>((resolve, reject) => {
          const process = spawn(soffice, ['--headless', '--convert-to', 'pdf', '--outdir', temporaryDirectory, inputPath], { windowsHide: true, shell: false, stdio: 'ignore' });
          const childTimeout = setTimeout(() => process.kill(), 30_000);
          process.once('error', () => { clearTimeout(childTimeout); reject(new DocumentProcessingError('Legacy Office conversion is not configured. Install LibreOffice or set LIBREOFFICE_PATH.', 415, 'legacy_office_unavailable')); });
          process.once('exit', code => { clearTimeout(childTimeout); code === 0 ? resolve() : reject(new DocumentProcessingError('LibreOffice could not convert this legacy Office file.')); });
        });
        bytes = await fs.readFile(outputPath);
        type = 'pdf';
      } finally {
        await fs.rm(temporaryDirectory, { recursive: true, force: true });
      }
    }
    const ast = await parseOffice(bytes, {
      fileType: type,
      allowRemoteAssets: false,
      extractAttachments: true,
      ocr: true,
      ocrConfig: tesseractPaths(),
      abortSignal: controller.signal,
      ignoreComments: true,
      decompressionLimits: {
        maxUncompressedBytes: MAX_ZIP_UNCOMPRESSED_BYTES,
        maxZipEntries: 2_000,
        maxTableCells: 100_000,
        maxXmlElements: 500_000,
        maxRawContentLength: 0,
        maxRepeatedContent: 2_000_000
      }
    });
    const output = await ast.to('text');
    const text = output.value.slice(0, MAX_DOCUMENT_TEXT_CHARS).trim();
    if (!text) throw new DocumentProcessingError('No readable text was found in this document. Scanned PDF pages need OCR text or image attachments.');
    return text;
  } catch (error) {
    if (error instanceof DocumentProcessingError) throw error;
    if (controller.signal.aborted) throw new DocumentProcessingError('Document processing exceeded the 45-second time limit.', 408, 'processing_timeout');
    throw new DocumentProcessingError('The document is encrypted, damaged, unsupported, or could not be safely extracted.');
  } finally {
    clearTimeout(timer);
  }
}
