# Postgres Visualizer

A browser tool that draws an ER diagram from a subset of PostgreSQL DDL. Type or paste `CREATE TABLE`, `CREATE TYPE ... AS ENUM` and `CREATE INDEX` statements on the left; the diagram on the right updates as you type. It reads text only: it does not connect to a database.

![The users/orders example: two tables, a foreign key from orders.user_id to users.id, and the detail panel for orders](docs/screenshot.png)

## Quick start

Requires Node.js 20 or newer (CI uses Node 22).

```bash
git clone https://github.com/Xyloforge/postgres-visualizer.git
cd postgres-visualizer
npm ci
npm run dev
```

Open the URL Vite prints (normally <http://localhost:5173>). On first load the editor contains a built-in demo schema (six tables and two enums); the **Demo** button brings it back at any time.

## Try the example

1. Click **Clear**.
2. Paste the contents of [`examples/users-orders.sql`](examples/users-orders.sql):

```sql
CREATE TABLE users (
    id         BIGSERIAL   PRIMARY KEY,
    email      TEXT        NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE orders (
    id          BIGSERIAL   PRIMARY KEY,
    user_id     BIGINT      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    status      TEXT        NOT NULL DEFAULT 'pending',
    total_cents INTEGER     NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_orders_total CHECK (total_cents >= 0)
);

CREATE INDEX idx_orders_user_id ON orders (user_id);
```

Expected result: the stats bar shows 2 tables, 8 columns, 1 FK and 1 index. A dashed line runs from `orders.user_id` to `users.id`. Clicking the `orders` card opens a panel with its columns (including `DEFAULT: 'pending'` and `ON DELETE CASCADE`), the `chk_orders_total` check, the index and the foreign key, and highlights the table's lines in the editor.

## What the parser reads

The parser (`src/parser.js`) is regex-based. It reads these statements and ignores everything else without an error:

| Statement | What it picks up |
| :--- | :--- |
| `CREATE TYPE name AS ENUM (...)` | Enum name and values |
| `CREATE TABLE [IF NOT EXISTS] name (...)` | Columns with type, `NOT NULL`, `PRIMARY KEY`, `UNIQUE`, `DEFAULT`, `GENERATED ALWAYS`, inline `REFERENCES t (col)` with `ON DELETE`; table-level `PRIMARY KEY (...)`, `UNIQUE (...)`, `CHECK (...)` and `FOREIGN KEY (...) REFERENCES t (...)`, named or unnamed |
| `CREATE [UNIQUE] INDEX [IF NOT EXISTS] name ON table (cols) [WHERE ...]` | Index name, table, columns, uniqueness, partial `WHERE` clause |

Known gaps (these produce no error; the statement or column is just missing from the diagram):

- **Quoted identifiers** (`"Order Items"`) and **schema-qualified names** (`public.users`) are not recognised. A table with such a name is skipped; a column with a quoted name is left out of its table.
- **`ALTER TABLE`** is ignored, so foreign keys added with `ALTER TABLE ... ADD CONSTRAINT` do not appear. `pg_dump` output uses both schema-qualified names and `ALTER TABLE` constraints, so it mostly will not render.
- `REFERENCES t` without a column list, `ON DELETE` on table-level foreign keys, and inline column `CHECK` constraints are not captured.
- Indexes with `USING` (for example `USING gin`) and expression indexes such as `(lower(email))` are skipped.
- Views, functions, triggers, `CREATE TEMP/UNLOGGED TABLE`, and MySQL, SQL Server or SQLite syntax are not supported.
- Only `--` comments inside a table body are stripped. A commented-out `CREATE TABLE` line at the top level is still drawn; `/* */` comments are not handled.

## Using the diagram

- **Move cards**: drag a table or enum card. Positions are saved per table name.
- **Pan**: drag the background, or hold Space and drag anywhere.
- **Zoom**: scroll wheel, or the `+` / `−` buttons. **Reset** restores zoom and pan; **Reset Layout** returns cards to the default grid.
- **Select**: click a card to open its detail panel; Shift+click or Shift+drag a box to select several cards and move them together.
- **Hover** a table to highlight its relationships.
- **Toolbar**: toggle split or single view, **Copy SQL**, **Download .sql**, **Clear**, **Demo**.

The **Brainstorm** tab is a separate freehand canvas ([Excalidraw](https://github.com/excalidraw/excalidraw)) for sketching. It is not connected to the schema.

### What is stored

Everything stays in the browser's `localStorage`: the editor text (`pg-schema-studio-sql`), card positions (`pg-schema-studio-positions`) and the Brainstorm drawing (`pg-schema-brainstorm`). The app has no backend. Clearing site data resets all three.

## Development

```bash
npm test        # parser tests (Node's built-in test runner)
npm run build   # production build into dist/
```

CI runs `npm ci`, `npm test` and `npm run build` on every push and pull request.

| Path | Contents |
| :--- | :--- |
| `src/parser.js` | DDL parser |
| `src/parser.test.js` | Fixture-based parser tests |
| `src/App.jsx` | Editor with syntax highlighting, SVG diagram, detail panel, toolbar |
| `src/Brainstorm.jsx` | Excalidraw canvas |
| `examples/users-orders.sql` | Example schema used in this README and in the tests |

Built with React 18 and Vite 6. The diagram is plain SVG with no diagram library; Excalidraw is the only runtime dependency besides React.

## License

No license has been chosen yet.
