export function fileExcerpt(text: string, startLine?: number, endLine?: number) {
  if (startLine === undefined && endLine === undefined) return text;
  const start = startLine ?? 1;
  if (!Number.isSafeInteger(start) || start < 1 || (endLine !== undefined && (!Number.isSafeInteger(endLine) || endLine < start)))
    throw Error('Invalid inclusive line range');
  const lines = text.split('\n');
  if (start > lines.length) throw Error('Start line is beyond the end of the file');
  return lines.slice(start - 1, endLine).join('\n');
}
