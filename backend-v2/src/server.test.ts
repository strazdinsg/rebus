import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Server } from "http";
import type { AddressInfo } from "net";
import * as jwt from "jsonwebtoken";

/**
 * HTTP-level integration tests: run the real Express server (tsoa routes,
 * JWT authentication middleware, error handler) against the in-memory
 * SQLite database.
 */

const TEST_SECRET = "server-test-secret-key-1234567890abcdef";
// Must be set before the authentication module is loaded (dynamic import below)
process.env.TEST_JWT_SECRET_KEY = TEST_SECRET;
const ALLOWED_ORIGIN = "http://allowed.example.com";
process.env.ALLOWED_ORIGINS = ALLOWED_ORIGIN;

let httpServer: Server;
let baseUrl: string;
let userId: number;
let otherUserId: number;
let adminId: number;
let challengeIds: number[];

beforeAll(async () => {
  const { server } = await import("./server");
  const { User } = await import("./database/model/user");
  const { Challenge } = await import("./database/model/challenge");
  const { Answer } = await import("./database/model/answer");

  await User.sync();
  await Challenge.sync();
  await Answer.sync();
  const admin = await User.create({ name: "Admin", pin: "1111", isAdmin: true });
  const user = await User.create({ name: "Team A", pin: "2222", isAdmin: false });
  const other = await User.create({ name: "Team B", pin: "3333", isAdmin: false });
  adminId = admin.id;
  userId = user.id;
  otherUserId = other.id;
  const challenges = await Challenge.bulkCreate([
    { question: "First challenge", maxScore: 10 },
    { question: "Second challenge", maxScore: 20 },
  ]);
  challengeIds = challenges.map((c) => c.id);
  await Answer.create({
    userId: userId,
    challengeId: challengeIds[0],
    answer: "Existing answer",
  });

  await new Promise<void>((resolve) => {
    httpServer = server.listen(0, () => resolve());
  });
  const { port } = httpServer.address() as AddressInfo;
  baseUrl = `http://localhost:${port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => httpServer.close(() => resolve()));
});

function createToken(
  id: number,
  roles: string[],
  options: jwt.SignOptions = {},
  secret: string = TEST_SECRET
): string {
  return jwt.sign({ roles }, secret, {
    jwtid: String(id),
    expiresIn: "1h",
    ...options,
  });
}

function userToken(): string {
  return createToken(userId, ["ROLE_USER"]);
}

function adminToken(): string {
  return createToken(adminId, ["ROLE_USER", "ROLE_ADMIN"]);
}

function get(path: string, token?: string, cookie?: string) {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (cookie) headers.Cookie = cookie;
  return fetch(baseUrl + path, { headers });
}

function post(path: string, body: unknown, token?: string) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return fetch(baseUrl + path, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

describe("Server: public endpoints", () => {
  it("GET / returns the welcome text", async () => {
    const response = await get("/");
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("Rebus backend, v2");
  });

  it("GET /challenges is accessible without a token", async () => {
    const response = await get("/challenges");
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.status).toBe("SUCCESS");
    expect(body.data).toHaveLength(2);
    expect(body.data[0].question).toBe("First challenge");
  });

  it("allows CORS requests from allowed origins", async () => {
    const response = await fetch(baseUrl + "/challenges", {
      headers: { Origin: ALLOWED_ORIGIN },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe(
      ALLOWED_ORIGIN
    );
  });

  it("does not allow CORS requests from other origins", async () => {
    const response = await fetch(baseUrl + "/challenges", {
      headers: { Origin: "http://evil.example.com" },
    });
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("Server: JWT authentication", () => {
  it("rejects requests without a token", async () => {
    const response = await get("/answers/my");
    expect(response.status).toBe(401);
    const body = await response.json();
    expect(body.status).toBe("ERROR");
  });

  it("rejects tokens signed with a wrong key", async () => {
    const token = createToken(userId, ["ROLE_USER"], {}, "a-wrong-secret-key");
    const response = await get("/answers/my", token);
    expect(response.status).toBe(401);
  });

  it("rejects expired tokens", async () => {
    const token = createToken(userId, ["ROLE_USER"], { expiresIn: -10 });
    const response = await get("/answers/my", token);
    expect(response.status).toBe(401);
  });

  it("rejects unsigned (alg=none) tokens", async () => {
    const token = jwt.sign({ roles: ["ROLE_USER"] }, null, {
      algorithm: "none",
      jwtid: String(userId),
    });
    const response = await get("/answers/my", token);
    expect(response.status).toBe(401);
  });

  it("accepts a valid bearer token", async () => {
    const response = await get("/answers/my", userToken());
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.status).toBe("SUCCESS");
    expect(body.data.teamId).toBe(userId);
    const answer = body.data.answers.find(
      (a: { challengeId: number }) => a.challengeId === challengeIds[0]
    );
    expect(answer.answer).toBe("Existing answer");
  });

  it("accepts a valid token in the jwt cookie", async () => {
    const response = await get(
      "/answers/my",
      undefined,
      `other=1; jwt=${userToken()}`
    );
    expect(response.status).toBe(200);
  });

  it("forbids admin endpoints for regular users", async () => {
    const response = await get("/answers", userToken());
    expect(response.status).toBe(403);
  });

  it("allows admin endpoints for admins", async () => {
    const response = await get("/answers", adminToken());
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.status).toBe("SUCCESS");
    expect(Array.isArray(body.data)).toBe(true);
  });
});

describe("Server: posting answers", () => {
  it("lets a user post an answer for themselves", async () => {
    const response = await post(
      `/answers/${challengeIds[1]}/${userId}`,
      { answer: "New answer" },
      userToken()
    );
    expect(response.status).toBe(200);

    const myAnswers = await (await get("/answers/my", userToken())).json();
    const answer = myAnswers.data.answers.find(
      (a: { challengeId: number }) => a.challengeId === challengeIds[1]
    );
    expect(answer.answer).toBe("New answer");
  });

  it("forbids posting an answer for another team", async () => {
    const response = await post(
      `/answers/${challengeIds[1]}/${otherUserId}`,
      { answer: "Sneaky answer" },
      userToken()
    );
    expect(response.status).toBe(403);
  });

  it("requires authentication for posting", async () => {
    const response = await post(`/answers/${challengeIds[1]}/${userId}`, {
      answer: "Anonymous answer",
    });
    expect(response.status).toBe(401);
  });

  it("validates the request body", async () => {
    const response = await post(
      `/answers/${challengeIds[1]}/${userId}`,
      { answer: "Answer", unexpectedField: "x" },
      userToken()
    );
    expect(response.status).toBe(422);
  });
});
