const FEEDS = [
  ["अनलाइनखबर", "https://www.onlinekhabar.com/feed"],
  ["सेतोपाटी", "https://www.setopati.com/feed"],
  ["रातोपाटी", "https://www.ratopati.com/feed"],
  ["समतल अनलाइन", "https://samatalonline.com/feed/"],
];

const get = async (url) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(7000), headers: { "user-agent": "Mozilla/5.0 (mero-hisab)" } });
  if (!r.ok) throw new Error(url + " " + r.status);
  return r;
};

const clean = (s = "") =>
  s.replace(/<!\[CDATA\[|\]\]>/g, "")
    .replace(/&#(x?)([0-9a-f]+);/gi, (_, x, n) => String.fromCodePoint(parseInt(n, x ? 16 : 10)))
    .replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
    .trim();

async function feed([source, url]) {
  const xml = await (await get(url)).text();
  return [...xml.matchAll(/<item[\s>][\s\S]*?<\/item>/g)].slice(0, 12).map(([item]) => ({
    source,
    title: clean(item.match(/<title>([\s\S]*?)<\/title>/)?.[1]),
    link: clean(item.match(/<link>([\s\S]*?)<\/link>/)?.[1]),
    summary: clean(clean(item.match(/<description>([\s\S]*?)<\/description>/)?.[1])
      .replace(/<[^>]*>/g, " ")).replace(/&nbsp;/g, " ").replace(/The post .* appeared first on .*$/s, "")
      .replace(/\s+/g, " ").trim().slice(0, 180),
    time: Date.parse(clean(item.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1])) || 0,
    image: clean(
      (item.match(/<(?:media:content|media:thumbnail|enclosure)[^>]*?url=["']([^"']+)["']/) ||
        item.match(/<img[^>]*?src=(?:["']|&quot;)(https:[^"'&\s]+)/))?.[1]),
  })).filter((n) => n.title && n.link.startsWith("https://"));
}

// फिडमा फोटो नभए समाचार पेजको मुख्य फोटो लिने
async function addImage(n) {
  if (n.image) return n;
  try {
    const r = await fetch(n.link, { signal: AbortSignal.timeout(3000), headers: { "user-agent": "Mozilla/5.0 (mero-hisab)" } });
    const html = r.ok ? await r.text() : "";
    const tag = html.match(/<meta[^>]+property=["']og:image["'][^>]*>/i)?.[0];
    n.image = clean(tag?.match(/content=["']([^"']+)["']/i)?.[1]);
  } catch {}
  return n;
}

async function forex() {
  const day = (ago) => new Date(Date.now() - ago * 864e5).toISOString().slice(0, 10);
  const url = `https://www.nrb.org.np/api/forex/v1/rates?page=1&per_page=10&from=${day(7)}&to=${day(0)}`;
  const list = (await (await get(url)).json()).data.payload;
  const last = list.sort((a, b) => a.date.localeCompare(b.date)).at(-1);
  const want = ["EUR", "USD", "GBP", "AUD", "INR"];
  return {
    date: last.date,
    rates: want.map((code) => last.rates.find((r) => r.currency.iso3 === code)).filter(Boolean)
      .map((r) => ({ name: `${r.currency.unit} ${r.currency.iso3}`, buy: r.buy, sell: r.sell })),
  };
}

export default async () => {
  const [fx, ...feeds] = await Promise.allSettled([forex(), ...FEEDS.map(async (f) => {
    const list = await feed(f);
    await Promise.all(list.slice(0, 6).map(addImage));
    return list;
  })]);
  const body = {
    forex: fx.status === "fulfilled" ? fx.value : null,
    news: feeds.flatMap((f) => (f.status === "fulfilled" ? f.value : [])).sort((a, b) => b.time - a.time),
  };
  const complete = body.forex && body.news.length;
  return new Response(JSON.stringify(body), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": complete ? "public, max-age=900" : "no-store",
    },
  });
};
