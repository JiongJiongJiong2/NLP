import { isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fromBuffer, type Entry } from 'yauzl';

export const MAX_EXTRACTED_CHARS = 500_000;
export interface ExtractedDocument { text: string; pages?: number; notes: string[] }

/** Verify the actual inflated stream before handing an OOXML archive to a parser. */
async function validateOfficeArchive(buffer: Buffer): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    fromBuffer(buffer, { lazyEntries: true, validateEntrySizes: true, strictFileNames: true }, (error, zip) => {
      if (error || !zip) { reject(new Error('Office 文件损坏或格式不正确')); return; }
      let count = 0, total = 0, ended = false;
      const names = new Set<string>();
      const fail = (error: Error) => { if (!ended) { ended = true; zip.close(); reject(error); } };
      zip.on('error', () => fail(new Error('Office 文件损坏或无法解压')));
      zip.on('end', () => { if (!ended) { ended = true; resolve(); } });
      zip.on('entry', (entry: Entry) => {
        if (++count > 2000 || names.has(entry.fileName) || entry.uncompressedSize > 16 * 1024 * 1024 || total + entry.uncompressedSize > 32 * 1024 * 1024 || (entry.generalPurposeBitFlag & 1)) {
          fail(new Error('Office 文件解压后过大、含重复条目或已加密，请简化文件后重试')); return;
        }
        names.add(entry.fileName);
        if (entry.fileName.endsWith('/')) { zip.readEntry(); return; }
        zip.openReadStream(entry, (error, stream) => {
          if (error || !stream) { fail(new Error('Office 文件条目无法读取')); return; }
          let bytes = 0;
          stream.on('data', (chunk: Buffer) => {
            bytes += chunk.length; total += chunk.length;
            if (bytes > 16 * 1024 * 1024 || total > 32 * 1024 * 1024) {
              stream.destroy(); fail(new Error('Office 文件解压后过大，请拆分文件'));
            }
          });
          stream.on('error', () => fail(new Error('Office 文件解压校验失败')));
          stream.on('end', () => { if (!ended) zip.readEntry(); });
        });
      });
      zip.readEntry();
    });
  });
}

export async function extractDocument(extension: string, buffer: Buffer): Promise<ExtractedDocument> {
  let text = '', pages: number | undefined;
  const notes: string[] = [];
  const check = () => { if (text.length > MAX_EXTRACTED_CHARS) throw new Error('提取文字超过 50 万字符，请拆分文件后上传'); };
  if (extension === '.pdf') {
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const loading = getDocument({ data: new Uint8Array(buffer), disableFontFace: true, useSystemFonts: false, stopAtErrors: true, verbosity: 0 });
    try {
      const document = await loading.promise;
      pages = document.numPages;
      if (pages > 200) throw new Error('PDF 超过 200 页，请拆分文件后上传');
      for (let number = 1; number <= pages; number++) {
        const page = await document.getPage(number), content = await page.getTextContent();
        text += `\n[第 ${number} 页]\n` + content.items.map(item => 'str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '').join('') + '\n';
        check(); page.cleanup();
      }
      if (!text.replace(/\[第 \d+ 页\]/g, '').trim()) throw new Error('PDF 未提取到文字，可能是扫描件；请先 OCR 或上传可复制文字的版本');
      notes.push('仅提取文字，图片和版式未解析；不执行 PDF 脚本。');
    } catch (error) {
      if (error instanceof Error && error.name === 'PasswordException') throw new Error('暂不支持加密 PDF，请解密后上传');
      throw error;
    } finally { await loading.destroy(); }
  } else if (extension === '.docx') {
    await validateOfficeArchive(buffer);
    const mammoth = await import('mammoth');
    const result = await mammoth.extractRawText({ buffer });
    text = result.value; check();
    notes.push('已提取正文和表格文字，图片、页眉页脚和版式未解析。');
    if (result.messages.length) notes.push('文档解析有提示，重要内容请与原文件核对。');
  } else if (extension === '.xlsx') {
    await validateOfficeArchive(buffer);
    const { default: ExcelJS } = await import('exceljs');
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(buffer as unknown as Parameters<typeof book.xlsx.load>[0]);
    if (book.worksheets.length > 50) throw new Error('Excel 超过 50 个工作表，请拆分文件');
    let cells = 0;
    for (const sheet of book.worksheets) {
      text += `\n[工作表：${sheet.name}]\n`;
      sheet.eachRow(row => {
        const values: string[] = [];
        row.eachCell(cell => {
          if (++cells > 100_000) throw new Error('Excel 非空单元格过多，请拆分文件');
          const value = cell.value;
          const formula = value && typeof value === 'object' && ('formula' in value || 'sharedFormula' in value);
          values.push(`${cell.address}: ${cell.text}${formula ? (value.result === undefined ? ' [公式未提供缓存值，未计算]' : ' [公式缓存值，未重新计算]') : ''}`);
        });
        text += values.join('\t') + '\n'; check();
      });
    }
    notes.push('保留工作表名、单元格位置和文字；公式使用已有缓存值，不计算公式，不读取图表或图片。');
  } else {
    const encoding = buffer[0] === 0xff && buffer[1] === 0xfe ? 'utf-16le' : buffer[0] === 0xfe && buffer[1] === 0xff ? 'utf-16be' : 'utf-8';
    try { text = new TextDecoder(encoding, { fatal: true }).decode(buffer); }
    catch { throw new Error('文本编码无法识别，请使用 UTF-8 或带 BOM 的 UTF-16 文本'); }
    if (/[\x00-\x08\x0e-\x1f]/.test(text)) throw new Error('文件包含二进制内容，请上传受支持的文本或文档');
    check();
  }
  if (!text.trim()) throw new Error('文件没有可读取的文字');
  return { text, ...(pages === undefined ? {} : { pages }), notes };
}

if (!isMainThread) {
  const { extension, data } = workerData as { extension: string; data: Uint8Array };
  extractDocument(extension, Buffer.from(data)).then(
    result => parentPort!.postMessage({ result }),
    error => parentPort!.postMessage({ error: error instanceof Error ? error.message : '文件解析失败' }),
  );
}
