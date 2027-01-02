// VPN4TV: the country a server's name points at, as an ISO 3166 code: a flag in
// the name («🇳🇱 Amsterdam»), or the code it starts with, as our own servers are
// named («DE21N · 960663»), «NL-2», «UK 1». The desktop client's menus have the
// same (src/main/vpn4tv/serverCountry.ts there); as ServerCountry.kt on Android.

const REGIONAL_A = 0x1f1e6;
const LEADING = /^([A-Z]{2})(?=[0-9\s\-_.·|,:/()[\]]|$)/u;
/** A protocol more often than a country, and regions that are no countries. */
const NOT_COUNTRIES = new Set(["SS", "EU", "EZ", "UN", "QO", "XA", "XB", "ZZ"]);

/** A code no country has comes back as it went in. */
const known = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" });

function isCountry(code: string): boolean {
  try {
    return /^[A-Z]{2}$/u.test(code) && !NOT_COUNTRIES.has(code) && known.of(code) !== undefined;
  } catch {
    return false;
  }
}

export function serverCountry(tag: string): string | null {
  const letters = [...tag].map((symbol) => (symbol.codePointAt(0) ?? 0) - REGIONAL_A);
  for (let at = 0; at + 1 < letters.length; at++) {
    const [first, second] = [letters[at], letters[at + 1]];
    if (first >= 0 && first < 26 && second >= 0 && second < 26) {
      const code = String.fromCharCode(65 + first, 65 + second);
      return isCountry(code) ? code : null;
    }
  }
  const lead = LEADING.exec(tag.trim())?.[1];
  const code = lead === "UK" ? "GB" : lead;
  return code !== undefined && isCountry(code) ? code : null;
}

export function countryName(code: string, language: string): string {
  try {
    return new Intl.DisplayNames([language], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** Countries by name with their servers by name, «DE2» before «DE10»; «auto» and those without a country are not among them. */
export function byCountry<T>(
  items: readonly T[],
  tagOf: (item: T) => string,
  language: string,
): { countries: { code: string; name: string; items: T[] }[]; others: T[] } {
  const compare = new Intl.Collator(language, { numeric: true }).compare;
  const found = new Map<string, T[]>();
  const others: T[] = [];
  for (const item of items) {
    const code = serverCountry(tagOf(item));
    if (code === null) {
      others.push(item);
    } else {
      found.set(code, [...(found.get(code) ?? []), item]);
    }
  }
  const sorted = (list: T[]): T[] => [...list].sort((a, b) => compare(tagOf(a), tagOf(b)));
  return {
    countries: [...found]
      .map(([code, list]) => ({ code, name: countryName(code, language), items: sorted(list) }))
      .sort((a, b) => compare(a.name, b.name)),
    others: sorted(others),
  };
}

export interface ListedServer {
  tag: string;
  type: string;
  urlTestDelay: number;
}

/** The app's own choice («auto») is a group among the servers. */
export function isAuto(item: ListedServer): boolean {
  return item.type === "urltest";
}

/** One that has not answered goes behind those that have. */
function delay(item: ListedServer): number {
  return item.urlTestDelay > 0 ? item.urlTestDelay : Number.MAX_SAFE_INTEGER;
}

/** The one that answers fastest by the delays known now; the first while none has one. */
export function fastest<T extends ListedServer>(items: readonly T[]): T {
  return items.reduce((best, item) => (delay(item) < delay(best) ? item : best));
}

function plain(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();
}

export interface ServerSection<T> {
  key: string;
  /** Empty above «auto», and when no server names a country. */
  title: string;
  items: T[];
}

/**
 * «Auto» first, then country by country, in the order of their names or of their
 * fastest servers; the servers that name no country last. The query is a part of
 * the name of a server or of its country.
 */
export function serverSections<T extends ListedServer>(
  items: readonly T[],
  options: { query: string; fastestFirst: boolean; language: string; auto: string; others: string },
): ServerSection<T>[] {
  const wanted = plain(options.query.trim());
  const has = (text: string): boolean => wanted === "" || plain(text).includes(wanted);
  const ordered = (list: T[]): T[] => (options.fastestFirst ? [...list].sort((a, b) => delay(a) - delay(b)) : list);
  const { countries, others } = byCountry(
    items.filter((item) => !isAuto(item)),
    (item) => item.tag,
    options.language,
  );
  const named = countries
    .map(({ code, name, items: servers }) => ({
      key: code,
      title: name,
      items: ordered(servers.filter((item) => has(name) || has(item.tag))),
    }))
    .filter((section) => section.items.length > 0);
  if (options.fastestFirst) {
    named.sort((a, b) => delay(a.items[0]) - delay(b.items[0]));
  }
  return [
    { key: "auto", title: "", items: items.filter((item) => isAuto(item) && (has(options.auto) || has(item.tag))) },
    ...named,
    {
      key: "others",
      title: countries.length > 0 ? options.others : "",
      items: ordered(others.filter((item) => has(item.tag))),
    },
  ].filter((section) => section.items.length > 0);
}
