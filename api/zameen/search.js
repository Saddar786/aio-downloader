const cheerio = require("cheerio");

const BASE = "https://www.sindhzameen.gos.pk";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:160.0) Gecko/20100101 Firefox/160.0";

function parseRecords(html) {
  const $ = cheerio.load(html);
  const cols = [
    "sno", "district", "taluka", "deh", "person",
    "scan_no", "entry_no", "entry_date", "status", "reason", "register"
  ];
  const rows = [];
  $("#myTable tr").each((_, tr) => {
    const tds = $(tr).find("td").map((__, td) => $(td).text().trim()).get();
    if (tds.length >= cols.length) {
      rows.push(Object.fromEntries(cols.map((k, i) => [k, tds[i]])));
    }
  });
  return rows;
}

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  try {
    const { cnic: rawCnic, captcha: rawCaptcha, sessionState } = req.body || {};
    const cnic = String(rawCnic || "").replace(/\D/g, "");
    const captcha = String(rawCaptcha || "").trim();

    if (cnic.length !== 13) {
      return res.status(400).json({ ok: false, error: "13-digit CNIC zaroori hai" });
    }
    if (!sessionState || !sessionState.cookie) {
      return res.status(400).json({ ok: false, error: "Session state missing — Refresh dabayein" });
    }

    const body = new URLSearchParams({
      __EVENTTARGET: "",
      __EVENTARGUMENT: "",
      __VIEWSTATE: sessionState.viewState || "",
      __VIEWSTATEGENERATOR: sessionState.viewStateGenerator || "",
      __EVENTVALIDATION: sessionState.eventValidation || "",
      txtNIC: cnic,
      txtCaptcha: captcha,
      btnSearch: "Search"
    });

    const postRes = await fetch(`${BASE}/SearchCNIC.aspx`, {
      method: "POST",
      redirect: "manual",
      headers: {
        "User-Agent": UA,
        "Content-Type": "application/x-www-form-urlencoded",
        Cookie: sessionState.cookie,
        Origin: BASE,
        Referer: `${BASE}/SearchCNIC.aspx`
      },
      body
    });

    const location = postRes.headers.get("location") || "";
    const recUrl = location
      ? new URL(location, BASE).toString()
      : `${BASE}/SearchCNICRec.aspx?NIC=${encodeURIComponent(cnic)}`;

    const getRes = await fetch(recUrl, {
      headers: {
        "User-Agent": UA,
        Cookie: sessionState.cookie,
        Referer: `${BASE}/SearchCNIC.aspx`
      }
    });

    const html = await getRes.text();
    const records = parseRecords(html);

    if (!records.length && !location) {
      return res.status(401).json({
        ok: false,
        postStatus: postRes.status,
        error: "CAPTCHA ya session reject hua — Refresh dabayein"
      });
    }

    return res.status(200).json({
      ok: true,
      cnic,
      postStatus: postRes.status,
      getStatus: getRes.status,
      redirectLocation: location || null,
      count: records.length,
      records
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
};
