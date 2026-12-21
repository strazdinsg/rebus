import { afterEach, beforeAll, afterAll } from "vitest";
import { cleanup } from "@testing-library/react";
// Adds jest-dom matchers (toBeInTheDocument, etc.) to vitest's expect
import "@testing-library/jest-dom/vitest";
import { setupServer } from "msw/node";
import { handlers } from "./apiRequestMocks";

// Set up MSW (Mock Service Worker) for API requests
export const server = setupServer(...handlers);

beforeAll(() => {
  server.listen();
});

afterEach(() => {
  // Reset API request mocks
  server.resetHandlers();
  // Cleanup the DOM tree after each test
  cleanup();
});

afterAll(() => {
  server.close();
});
