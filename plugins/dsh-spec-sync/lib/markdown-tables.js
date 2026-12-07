/** Markdown table preprocessing for Feishu docx. Pure: no I/O. */

/**
 * Feishu docx only creates tables up to 9 rows and 9 columns per block
 * (larger sizes are rejected with code 1770001 "invalid param"), so wide/long
 * markdown tables are split into several tables that each stay within the limit.
 * Header rows are repeated in every part so each fragment stays readable.
 */

const MAX_ROWS = 9;
const MAX_COLS = 9;

const isFenceLine = (line) => /^\s*(```|~~~)/.test(line);

function splitCells(line) {
  const trimmed = line.trim();
  const inner = trimmed.startsWith("|") ? trimmed.slice(1) : trimmed;
  const withoutTail = inner.endsWith("|") ? inner.slice(0, -1) : inner;
  const cells = [];
  let current = "";
  for (let index = 0; index < withoutTail.length; index += 1) {
    const char = withoutTail[index];
    if (char === "\\" && withoutTail[index + 1] === "|") {
      current += "\\|";
      index += 1;
      continue;
    }
    if (char === "|") {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  cells.push(current.trim());
  return cells;
}

const isSeparator = (line) => {
  if (!line.includes("|")) return false;
  const cells = splitCells(line);
  if (cells.length === 0) return false;
  return cells.every((cell) => /^:?-{3,}:?$/.test(cell));
};

function renderTable(header, rows) {
  const line = (cells) => `| ${cells.join(" | ")} |`;
  return [line(header), line(header.map(() => "---")), ...rows.map(line)].join("\n");
}

/** Column-wise fragments of one table; each fragment keeps the same header cells. */
function splitColumns(header, rows, maxCols) {
  const parts = [];
  for (let start = 0; start < header.length; start += maxCols) {
    const end = start + maxCols;
    parts.push({
      header: header.slice(start, end),
      rows: rows.map((row) => row.slice(start, end)),
    });
  }
  return parts;
}

/** Split tables so every output table has at most `maxRows` rows (header included) and `maxCols` columns. */
export function splitMarkdownTables(markdown, { maxRows = MAX_ROWS, maxCols = MAX_COLS } = {}) {
  const text = String(markdown ?? "");
  const lines = text.split("\n");
  const out = [];
  let inFence = false;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (isFenceLine(line)) {
      inFence = !inFence;
      out.push(line);
      continue;
    }
    const isTableStart = !inFence && line.includes("|") && isSeparator(lines[index + 1] ?? "");
    if (!isTableStart) {
      out.push(line);
      continue;
    }

    const header = splitCells(line);
    const rows = [];
    let cursor = index + 2;
    while (cursor < lines.length && lines[cursor].includes("|") && lines[cursor].trim() !== "") {
      rows.push(splitCells(lines[cursor]));
      cursor += 1;
    }

    const width = Math.max(header.length, 1);
    const fits = rows.length + 1 <= maxRows && width <= maxCols;
    if (fits) {
      out.push(renderTable(header, rows));
    } else {
      const fragments = [];
      for (const columnPart of splitColumns(header, rows, maxCols)) {
        const dataRows = columnPart.rows;
        for (let start = 0; start < dataRows.length; start += maxRows - 1) {
          fragments.push(renderTable(columnPart.header, dataRows.slice(start, start + maxRows - 1)));
        }
      }
      out.push(fragments.join("\n\n"));
    }
    index = cursor - 1;
  }

  return out.join("\n");
}
