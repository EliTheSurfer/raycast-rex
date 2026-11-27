import { describe, expect, it } from "vitest";
import {
  basename,
  fileUrlToPath,
  lastLines,
  markdownCode,
  parseEnvironment,
  parseShellWords,
  shellCommandLine,
  shellQuote,
  withEnvironment,
} from "../src/lib/parsers";

describe("parseEnvironment", () => {
  it("reads KEY=VALUE lines, skipping blanks and comments", () => {
    expect(parseEnvironment("ROLE=review\n\n# note\n PORT = 3000 \nNO_PROXY=localhost,127.0.0.1")).toEqual([
      "ROLE=review",
      "PORT=3000",
      "NO_PROXY=localhost,127.0.0.1",
    ]);
  });

  it("keeps = inside values and allows empty values", () => {
    expect(parseEnvironment("A=b=c\nEMPTY=")).toEqual(["A=b=c", "EMPTY="]);
  });

  it("rejects lines without a key or with an invalid key", () => {
    expect(() => parseEnvironment("novalue")).toThrow("Use KEY=VALUE");
    expect(() => parseEnvironment("=x")).toThrow("Use KEY=VALUE");
    expect(() => parseEnvironment("1A=x")).toThrow("Invalid environment key");
  });
});

describe("parseShellWords", () => {
  it("splits on whitespace and honours quotes and escapes", () => {
    expect(parseShellWords(`--model "o4 mini" --name 'a b' c\\ d ""`)).toEqual([
      "--model",
      "o4 mini",
      "--name",
      "a b",
      "c d",
      "",
    ]);
  });

  it("keeps backslashes inside single quotes", () => {
    expect(parseShellWords(`'a\\b'`)).toEqual(["a\\b"]);
  });

  it("rejects unterminated quotes and trailing backslashes", () => {
    expect(() => parseShellWords(`"open`)).toThrow("unterminated double quote");
    expect(() => parseShellWords(`a\\`)).toThrow("unescaped backslash");
  });

  it("returns nothing for blank input", () => {
    expect(parseShellWords("   ")).toEqual([]);
  });
});

describe("quoting", () => {
  it("quotes only when needed and round-trips through parseShellWords", () => {
    expect(shellQuote("codex")).toBe("codex");
    expect(shellQuote("")).toBe("''");
    expect(shellQuote("it's")).toBe(`'it'\\''s'`);
    const argv = ["codex", "--prompt", "fix it's bug", "$HOME", ""];
    expect(parseShellWords(shellCommandLine(argv))).toEqual(argv);
  });

  it("wraps a command with env only when there is an environment", () => {
    expect(withEnvironment([], ["claude"])).toEqual(["claude"]);
    expect(withEnvironment(["A=1"], ["claude"])).toEqual(["/usr/bin/env", "A=1", "claude"]);
  });
});

describe("helpers", () => {
  it("decodes file URLs from OSC 7", () => {
    expect(fileUrlToPath("file://mac-host/Users/user/My%20Project")).toBe("/Users/user/My Project");
    expect(fileUrlToPath("/plain/path")).toBe("/plain/path");
    expect(fileUrlToPath("relative")).toBeUndefined();
    expect(fileUrlToPath(undefined)).toBeUndefined();
  });

  it("keeps the last lines without trailing blank lines", () => {
    expect(lastLines("a\nb\nc\n\n", 2)).toBe("b\nc");
    expect(lastLines("a", 5)).toBe("a");
  });

  it("fences code with a fence longer than any backtick run", () => {
    expect(markdownCode("x")).toBe("```\nx\n```");
    expect(markdownCode("a ```` b")).toBe("`````\na ```` b\n`````");
  });

  it("takes basenames", () => {
    expect(basename("/a/b/")).toBe("b");
    expect(basename("claude")).toBe("claude");
    expect(basename("")).toBeUndefined();
  });
});
