const BASE = "https://www.sindhzameen.gos.pk";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:160.0) Gecko/20100101 Firefox/160.0";

const COLS = [
  "sno", "district", "taluka", "deh", "person",
  "scan_no", "entry_no", "entry_date", "status", "reason", "register"
];

function stripTags(s) {
  return String(s || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseRecords(html) {
  const tbodyMatch = html.match(/<tbody[^>]*id=["']myTable["'][^>]*>([\s\S]*?)<\/tbody>/i);
  const scope = tbodyMatch ? tbodyMatch[1] : html;
  const trMatches = [...scope.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
  const rows = [];

  for (const m of trMatches) {
    const tds = [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(x => stripTags(x[1]));
    if (tds.length >= COLS.length) {
      rows.push(Object.fromEntries(COLS.map((k, i) => [k, tds[i]])));
    }
  }
  return rows;
}

async function fetchWithTimeout(url, opts, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

module.exports = async (req, res) => {
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  let postStatus = null;
  let stage = "init";
  let recUrl = "";

  try {
    const bodyData = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    const { cnic: rawCnic, captcha: rawCaptcha, sessionState } = bodyData;
    const cnic = String(rawCnic || "").replace(/\D/g, "");
    const captcha = String(rawCaptcha || "").trim();

    if (cnic.length !== 13) {
      return res.status(400).json({ ok: false, error: "13-digit CNIC zaroori hai" });
    }
    if (!sessionState || !sessionState.cookie) {
      return res.status(400).json({ ok: false, error: "Session missing — Refresh dabayein" });
    }

    const formBody = new URLSearchParams({
      __EVENTTARGET: "",
      __EVENTARGUMENT: "",
      __VIEWSTATE: sessionState.viewState || "",
      __VIEWSTATEGENERATOR: sessionState.viewStateGenerator || "",
      __EVENTVALIDATION: sessionState.eventValidation || "",
      txtNIC: cnic,
      txtCaptcha: captcha,
      btnSearch: "Search"
    });

    stage = "POST /SearchCNIC.aspx";
    const postRes = await fetchWithTimeout(
      `${BASE}/SearchCNIC.aspx`,
      {
        method: "POST",
        redirect: "manual",
        headers: {
          "User-Agent": UA,
          "Content-Type": "application/x-www-form-urlencoded",
          Cookie: sessionState.cookie,
          Origin: BASE,
          Referer: `${BASE}/SearchCNIC.aspx`,
          Connection: "close"
        },
        body: formBody.toString()
      },
      15000
    );
    postStatus = postRes.status;

    const location = postRes.headers.get("location") || "";
    recUrl = location
      ? new URL(location, BASE).toString()
      : `${BASE}/SearchCNICRec.aspx?NIC=${encodeURIComponent(cnic)}`;

    stage = "GET /SearchCNICRec.aspx";
    const getRes = await fetchWithTimeout(
      recUrl,
      {
        headers: {
          "User-Agent": UA,
          Cookie: sessionState.cookie,
          Referer: `${BASE}/SearchCNIC.aspx`,
          Connection: "close"
        }
      },
      105000
    );

    const html = await getRes.text();
    const records = parseRecords(html);
    const hasNoRecordModal = /NoRecordModal|No record found/i.test(html);

    if (!records.length && !location && !hasNoRecordModal) {
      return res.status(401).json({
        ok: false,
        postStatus,
        recUrl,
        error: "CAPTCHA ya session reject hua — Refresh dabayein"
      });
    }

    return res.status(200).json({
      ok: true,
      cnic,
      postStatus,
      getStatus: getRes.status,
      redirectLocation: location || null,
      recUrl,
      count: records.length,
      records
    });
  } catch (err) {
    const isAbort = err?.name === "AbortError" || err?.name === "TimeoutError";
    return res.status(504).json({
      ok: false,
      postStatus,
      recUrl: recUrl || null,
      error: isAbort ? `Timeout at ${stage}` : (err?.message || "Search failed")
    });
  }
};
