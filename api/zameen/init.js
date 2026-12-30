const cheerio = require("cheerio");

const BASE = "https://www.sindhzameen.gos.pk";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:160.0) Gecko/20100101 Firefox/160.0";

function extractCookie(res) {
  const raw = res.headers.get("set-cookie") || "";
  const m = raw.match(/ASP\.NET_SessionId=[^;]+/);
  return m ? m[0] : "";
}

function parseFormState(html) {
  const $ = cheerio.load(html);
  const imgSrc = $('img[src*="Captcha"], img[id*="Captcha"], img[id*="captcha"]').attr("src") || "";
  return {
    viewState: $("#__VIEWSTATE").val() || "",
    viewStateGenerator: $("#__VIEWSTATEGENERATOR").val() || "",
    eventValidation: $("#__EVENTVALIDATION").val() || "",
    captchaUrl: imgSrc ? new URL(imgSrc, BASE).toString() : ""
  };
}

module.exports = async (req, res) => {
  if (req.method !== "GET") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  try {
    const r = await fetch(`${BASE}/SearchCNIC.aspx`, {
      headers: { "User-Agent": UA, "Accept-Encoding": "gzip, deflate, br" }
    });
    const html = await r.text();
    const cookie = extractCookie(r);
    const state = parseFormState(html);

    if (!cookie) {
      return res.status(502).json({ ok: false, error: "ASP.NET_SessionId nahi mila" });
    }

    let captchaDataUrl = "";
    if (state.captchaUrl) {
      const cr = await fetch(state.captchaUrl, {
        headers: { "User-Agent": UA, Cookie: cookie, Referer: `${BASE}/SearchCNIC.aspx` }
      });
      const buf = Buffer.from(await cr.arrayBuffer());
      const mime = cr.headers.get("content-type") || "image/png";
      captchaDataUrl = `data:${mime};base64,${buf.toString("base64")}`;
    }

    return res.status(200).json({
      ok: true,
      sessionState: {
        cookie,
        viewState: state.viewState,
        viewStateGenerator: state.viewStateGenerator,
        eventValidation: state.eventValidation
      },
      captchaDataUrl,
      hasCaptcha: Boolean(captchaDataUrl)
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
};
