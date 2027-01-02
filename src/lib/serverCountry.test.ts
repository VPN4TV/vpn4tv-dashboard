import { describe, expect, it } from "vitest";

import { fastest, serverCountry, serverSections, type ListedServer } from "./serverCountry";

const server = (tag: string, urlTestDelay = 0, type = "vless"): ListedServer => ({ tag, type, urlTestDelay });
const LIST = [server("auto", 41, "urltest"), server("NL2", 50), server("DE10", 41), server("plain", 10), server("DE2", 90), server("FI1")];
const show = (options: { query?: string; fastestFirst?: boolean; language?: string }, items = LIST) =>
  serverSections(items, {
    query: "",
    fastestFirst: false,
    language: "en",
    auto: "Auto (the best)",
    others: "Others",
    ...options,
  }).map(({ title, items: servers }) => [title, servers.map(({ tag }) => tag)]);

describe("the servers of a key", () => {
  it("stand under their countries, «auto» first and the nameless last", () => {
    expect(show({})).toEqual([
      ["", ["auto"]],
      ["Finland", ["FI1"]],
      ["Germany", ["DE2", "DE10"]],
      ["Netherlands", ["NL2"]],
      ["Others", ["plain"]],
    ]);
  });

  it("go by their delay on wish, one without an answer last", () => {
    expect(show({ fastestFirst: true })).toEqual([
      ["", ["auto"]],
      ["Germany", ["DE10", "DE2"]],
      ["Netherlands", ["NL2"]],
      ["Finland", ["FI1"]],
      ["Others", ["plain"]],
    ]);
  });

  it("are found by a part of their name or of their country's, in the language of the window", () => {
    expect(show({ query: " герм", language: "ru" })).toEqual([["Германия", ["DE2", "DE10"]]]);
    expect(show({ query: "nl2" })).toEqual([["Netherlands", ["NL2"]]]);
    expect(show({ query: "paises", language: "es" })).toEqual([["Países Bajos", ["NL2"]]]);
    expect(show({ query: "best" })).toEqual([["", ["auto"]]]);
    expect(show({ query: "zzz" })).toEqual([]);
  });

  it("have no titles when none of them names a country", () => {
    expect(show({}, [server("b"), server("a")])).toEqual([["", ["a", "b"]]]);
  });

  it("have a fastest one, the first while nothing is measured", () => {
    expect(fastest([server("a"), server("b", 90), server("c", 40)]).tag).toBe("c");
    expect(fastest([server("a"), server("b")]).tag).toBe("a");
  });
});

it("a country by the letters at the beginning or by a flag", () => {
  expect(["DE21N · 1", "UK 1", "🇳🇱 Amsterdam", "SS-1", "auto", "ZZ9", "Server"].map(serverCountry)).toEqual([
    "DE",
    "GB",
    "NL",
    null,
    null,
    null,
    null,
  ]);
});
