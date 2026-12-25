// PUT /api/me/virtues against the real drizzle neon-http client, with only the
// network boundary (db.batch) faked. neon-http has no transaction support, so
// db.transaction is left real: using it makes these requests 500.
import { PUT } from "@/app/api/me/virtues/route";
import { db } from "@/db";

const USER_ID = "5f0e9f8e-1c1d-4b7a-9d3e-2f1a0c9b8a7d";

jest.mock("@/lib/auth/access-token", () => ({
  requireUser: jest.fn(async () => ({ id: "5f0e9f8e-1c1d-4b7a-9d3e-2f1a0c9b8a7d" })),
}));

type Statement = { toSQL(): { sql: string; params: unknown[] } };

const DELETE_SQL = 'delete from "user_virtues" where "user_virtues"."user_id" = $1';
const INSERT_SQL =
  'insert into "user_virtues" ("user_id", "position", "virtue") values ($1, $2, $3), ($4, $5, $6), ($7, $8, $9)';

const insertParams = (virtues: string[]) =>
  virtues.flatMap((virtue, i) => [USER_ID, i + 1, virtue]);

function put(virtues: string[]) {
  return PUT(
    new Request("https://api.test.example/api/me/virtues", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ virtues }),
    }),
    {},
  );
}

describe("PUT /api/me/virtues", () => {
  /** Rows of user_virtues, keyed like its (user_id, position) primary key. */
  let rows: Map<string, unknown>;
  let batches: ReturnType<Statement["toSQL"]>[][];

  beforeEach(() => {
    rows = new Map();
    batches = [];
    jest.spyOn(db, "batch").mockImplementation((async (queries: Statement[]) => {
      const statements = queries.map((q) => q.toSQL());
      batches.push(statements);
      for (const { sql, params } of statements) {
        if (sql.startsWith("delete")) rows.clear();
        else {
          for (let i = 0; i < params.length; i += 3) {
            const key = `${params[i]}:${params[i + 1]}`;
            if (rows.has(key)) throw new Error("duplicate key");
            rows.set(key, params[i + 2]);
          }
        }
      }
      return [];
    }) as never);
  });

  afterEach(() => jest.restoreAllMocks());

  it("replaces already-saved virtues on a second call, in one batch each", async () => {
    const transaction = jest.spyOn(db, "transaction");
    const first = ["Honesty", "Patience", "Courage"];
    const second = ["Kindness", "Honesty", "Focus"];

    for (const virtues of [first, second]) {
      const res = await put(virtues);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ virtues });
    }

    expect(transaction).not.toHaveBeenCalled();
    expect(batches).toEqual(
      [first, second].map((virtues) => [
        { sql: DELETE_SQL, params: [USER_ID] },
        { sql: INSERT_SQL, params: insertParams(virtues) },
      ]),
    );
    expect([...rows.values()]).toEqual(second);
  });
});
