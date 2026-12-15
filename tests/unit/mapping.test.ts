import { CompassEntry, ErrorBody, Task } from "@/contract";
import { computeOverallScore, toCompassDto } from "@/lib/compass";
import { localDate } from "@/lib/dates";
import { pgErrorCode, readJson, toErrorResponse } from "@/lib/errors";
import { HttpError } from "@/lib/http-error";
import { toTaskColumns, toTaskDto } from "@/lib/tasks";
import { MePatch } from "@/contract";

describe("computeOverallScore", () => {
  it.each([
    [8, 7, 9, 80],
    [10, 7, 9, 86],
    [0, 0, 0, 0],
    [10, 10, 10, 100],
    [1, 0, 0, 3],
  ])("%i + %i + %i -> %i (floor, like the app)", (a, b, c, expected) => {
    expect(computeOverallScore(a, b, c)).toBe(expected);
    expect(computeOverallScore(a, b, c)).toBe(Math.floor(((a + b + c) / 30) * 100));
  });
});

const now = new Date("2026-12-14T03:00:00.000Z");

describe("toCompassDto", () => {
  it("produces a contract-valid CompassEntry and omits null notes", () => {
    const dto = toCompassDto({
      id: 3,
      userId: "0b6f9c64-0a3b-4f1e-9a52-6a4c3f0f3b8e",
      entryDate: "2026-12-14",
      virtue1: "Honesty",
      virtue1Score: 8,
      virtue1Note: "note",
      virtue2: "Patience",
      virtue2Score: 7,
      virtue2Note: null,
      virtue3: "Courage",
      virtue3Score: 9,
      virtue3Note: null,
      overallScore: 80,
      createdAt: now,
      updatedAt: now,
    });
    expect(CompassEntry.parse(dto)).toEqual(dto);
    expect(dto.creationDate).toBe("2026-12-14");
    expect("virtue2Note" in dto && dto.virtue2Note !== undefined).toBe(false);
    expect(JSON.parse(JSON.stringify(dto))).not.toHaveProperty("virtue2Note");
  });
});

describe("tasks mapping", () => {
  const row = {
    id: "5f0e9f8e-1c1d-4b7a-9d3e-2f1a0c9b8a7d",
    userId: "0b6f9c64-0a3b-4f1e-9a52-6a4c3f0f3b8e",
    title: "Read",
    description: "",
    isCompleted: false,
    completedAt: null,
    scheduledAt: new Date("2026-12-13T17:00:00.000Z"),
    createdAt: now,
    updatedAt: now,
  };

  it("maps rows to contract-valid Tasks", () => {
    const dto = toTaskDto(row);
    expect(Task.parse(dto)).toEqual(dto);
    expect(dto.scheduledDate).toBe("2026-12-13T17:00:00.000Z");
    expect(toTaskDto({ ...row, scheduledAt: null }).scheduledDate).toBeNull();
  });

  it("prefers scheduledDate over the legacy scheduledAt", () => {
    expect(
      toTaskColumns({
        scheduledDate: "2026-12-14T00:00:00+07:00",
        scheduledAt: "2026-01-01T00:00:00Z",
      }).scheduledAt,
    ).toEqual(new Date("2026-12-13T17:00:00.000Z"));
    expect(toTaskColumns({ scheduledAt: "2026-01-01T00:00:00Z" }).scheduledAt).toEqual(
      new Date("2026-01-01T00:00:00Z"),
    );
    expect(toTaskColumns({ scheduledDate: null, scheduledAt: "2026-01-01T00:00:00Z" }).scheduledAt).toBeNull();
  });

  it("sets and clears completedAt with isCompleted", () => {
    expect(toTaskColumns({ isCompleted: true }, now)).toEqual({ isCompleted: true, completedAt: now });
    expect(toTaskColumns({ isCompleted: false }, now)).toEqual({ isCompleted: false, completedAt: null });
  });

  it("leaves absent fields untouched and stores null description as empty", () => {
    expect(toTaskColumns({ title: "x" })).toEqual({ title: "x" });
    expect(toTaskColumns({ description: null })).toEqual({ description: "" });
  });
});

describe("localDate", () => {
  it("returns the calendar day in the given timezone", () => {
    const instant = new Date("2026-12-13T18:30:00Z");
    expect(localDate("Asia/Vientiane", instant)).toBe("2026-12-14");
    expect(localDate("UTC", instant)).toBe("2026-12-13");
    expect(localDate("America/Los_Angeles", instant)).toBe("2026-12-13");
  });
});

describe("error envelope", () => {
  async function body(res: Response) {
    return ErrorBody.parse(await res.json());
  }

  it("maps HttpError", async () => {
    const res = toErrorResponse(new HttpError(404, "Task not found", "not_found"));
    expect(res.status).toBe(404);
    expect(await body(res)).toEqual({ message: "Task not found", code: "not_found" });
  });

  it("maps ZodError to 400 with issues", async () => {
    const result = MePatch.safeParse({ timezone: "Mars/Olympus" });
    expect(result.success).toBe(false);
    const res = toErrorResponse(result.error);
    expect(res.status).toBe(400);
    const json = await body(res);
    expect(json.code).toBe("validation_failed");
    expect(json.message).toMatch(/^timezone: /);
    expect(json.issues?.[0].path).toBe("timezone");
  });

  it("maps a nested FK violation (deleted account) to 401", async () => {
    const err = new Error("query failed", { cause: Object.assign(new Error("fk"), { code: "23503" }) });
    expect(pgErrorCode(err)).toBe("23503");
    const res = toErrorResponse(err);
    expect(res.status).toBe(401);
    expect((await body(res)).code).toBe("account_deleted");
  });

  it("hides unexpected errors behind a 500", async () => {
    const spy = jest.spyOn(console, "error").mockImplementation(() => {});
    const res = toErrorResponse(new Error("boom"));
    expect(res.status).toBe(500);
    expect(await body(res)).toEqual({ message: "Internal server error" });
    spy.mockRestore();
  });
});

describe("readJson", () => {
  const req = (body: string) => new Request("https://x.test", { method: "POST", body });
  it("treats an empty body as {}", async () => {
    await expect(readJson(req(""))).resolves.toEqual({});
  });
  it("400s on invalid JSON", async () => {
    await expect(readJson(req("{"))).rejects.toMatchObject({ status: 400, code: "invalid_json" });
  });
});
