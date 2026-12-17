// PostgreSQL DDL parser used by the diagram. It is regex-based and reads a
// subset of DDL: CREATE TYPE ... AS ENUM, CREATE TABLE and CREATE INDEX.
// Every other statement is ignored. See README.md for the supported subset.

// ── SQL Parser ──────────────────────────────────────────────────────────────
export function parseSQL(sql) {
  const enums = [];
  const tables = [];

  const lineOf = (idx) => sql.slice(0, idx).split("\n").length - 1;

  const enumRe = /CREATE\s+TYPE\s+(\w+)\s+AS\s+ENUM\s*\(([^)]+)\)/gi;
  let m;
  while ((m = enumRe.exec(sql))) {
    const values = m[2].match(/'([^']+)'/g)?.map((v) => v.replace(/'/g, "")) || [];
    const lineStart = lineOf(m.index);
    const lineEnd = lineStart + m[0].split("\n").length - 1;
    enums.push({ name: m[1], values, lineStart, lineEnd });
  }

  const tableRe = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(\w+)\s*\(([\s\S]*?)\);/gi;
  while ((m = tableRe.exec(sql))) {
    const tableName = m[1];
    const body = m[2].replace(/--[^\n]*/g, ""); // strip inline comments
    const columns = [];
    const constraints = [];
    const foreignKeys = [];
    const lines = splitTopLevel(body);

    for (const raw of lines) {
      const line = raw.replace(/\s+/g, " ").trim(); // collapse multi-line into one
      if (!line) continue;

      if (/^\s*(CONSTRAINT|PRIMARY\s+KEY|UNIQUE|CHECK|FOREIGN\s+KEY)/i.test(line)) {
        const cName = line.match(/CONSTRAINT\s+(\w+)/i)?.[1] || null;
        if (/PRIMARY\s+KEY\s*\(([^)]+)\)/i.test(line)) {
          const cols = line.match(/PRIMARY\s+KEY\s*\(([^)]+)\)/i)[1].split(",").map((c) => c.trim());
          constraints.push({ type: "PRIMARY KEY", name: cName, columns: cols });
        } else if (/UNIQUE\s*\(([^)]+)\)/i.test(line)) {
          const cols = line.match(/UNIQUE\s*\(([^)]+)\)/i)[1].split(",").map((c) => c.trim());
          constraints.push({ type: "UNIQUE", name: cName, columns: cols });
        } else if (/CHECK\s*\(/i.test(line)) {
          const expr = extractParenContent(line, line.search(/CHECK\s*\(/i) + line.match(/CHECK\s*\(/i)[0].length - 1);
          constraints.push({ type: "CHECK", name: cName, expression: expr });
        } else if (/FOREIGN\s+KEY/i.test(line)) {
          const fkCols = line.match(/FOREIGN\s+KEY\s*\(([^)]+)\)/i)?.[1]?.split(",").map((c) => c.trim()) || [];
          const refMatch = line.match(/REFERENCES\s+(\w+)\s*\(([^)]+)\)/i);
          if (refMatch) foreignKeys.push({ columns: fkCols, refTable: refMatch[1], refColumns: refMatch[2].split(",").map((c) => c.trim()) });
        }
        continue;
      }

      const colMatch = line.match(/^(\w+)\s+(.+)/);
      if (!colMatch) continue;
      const colName = colMatch[1];
      if (["CONSTRAINT", "PRIMARY", "UNIQUE", "CHECK", "FOREIGN"].includes(colName.toUpperCase())) continue;

      const rest = colMatch[2];
      const col = {
        name: colName,
        type: extractType(rest),
        nullable: !/NOT\s+NULL/i.test(rest),
        pk: /PRIMARY\s+KEY/i.test(rest),
        unique: /UNIQUE/i.test(rest) && !/PRIMARY/i.test(rest),
        default: extractDefault(rest),
        generated: /GENERATED\s+ALWAYS/i.test(rest),
        references: null,
        checks: [],
      };

      const refM = rest.match(/REFERENCES\s+(\w+)\s*\(([^)]+)\)/i);
      if (refM) {
        col.references = { table: refM[1], column: refM[2].trim() };
        const onDel = rest.match(/ON\s+DELETE\s+(CASCADE|SET\s+NULL|SET\s+DEFAULT|RESTRICT|NO\s+ACTION)/i);
        if (onDel) col.references.onDelete = onDel[1].toUpperCase();
        foreignKeys.push({ columns: [colName], refTable: refM[1], refColumns: [refM[2].trim()] });
      }
      columns.push(col);
    }

    for (const c of constraints) {
      if (c.type === "PRIMARY KEY") {
        for (const cn of c.columns) {
          const col = columns.find((x) => x.name === cn);
          if (col) col.pk = true;
        }
      }
    }
    const lineStart = lineOf(m.index);
    const lineEnd = lineStart + m[0].split("\n").length - 1;
    tables.push({ name: tableName, columns, constraints, foreignKeys, lineStart, lineEnd });
  }

  const indexes = [];
  const idxRe = /CREATE\s+(UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?(\w+)\s+ON\s+(\w+)\s*\(([^)]+)\)(\s+WHERE\s+.+?)?(?=;)/gi;
  while ((m = idxRe.exec(sql))) {
    indexes.push({ name: m[2], table: m[3], unique: !!m[1], columns: m[4].split(",").map((c) => c.trim()), partial: m[5]?.trim() || null });
  }
  return { enums, tables, indexes };
}

function splitTopLevel(s) {
  const parts = [];
  let depth = 0, start = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "(") depth++;
    else if (s[i] === ")") depth--;
    else if (s[i] === "," && depth === 0) { parts.push(s.slice(start, i)); start = i + 1; }
  }
  parts.push(s.slice(start));
  return parts;
}

function extractType(s) {
  const t = s.match(/^(\w+(?:\s*\([^)]+\))?(?:\s*\[\])?)/i);
  return t ? t[1].toUpperCase() : "UNKNOWN";
}

function extractDefault(s) {
  // The default ends at the next column keyword or at the end of the definition.
  const m = s.match(/DEFAULT\s+(.+?)(?=\s+(?:NOT|NULL|PRIMARY|UNIQUE|REFERENCES|CHECK|CONSTRAINT|GENERATED)|\s*$)/i);
  return m ? m[1].trim() : null;
}

function extractParenContent(s, openIdx) {
  let depth = 0;
  for (let i = openIdx; i < s.length; i++) {
    if (s[i] === "(") depth++;
    else if (s[i] === ")") { depth--; if (depth === 0) return s.slice(openIdx, i + 1); }
  }
  return s.slice(openIdx);
}
