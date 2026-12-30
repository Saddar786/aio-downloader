const BASE = "https://www.sindhzameen.gos.pk";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:160.0) Gecko/20100101 Firefox/160.0";

function getCookies(res) {
  if (typeof res.headers.getSetCookie === "function") {
    return res.headers.getSetCookie().join("; ");
  }
  return res.headers.get("set-cookie") || "";
}

function extractSessionCookie(res) {
  const raw = getCookies(res);
  const m = raw.match(/ASP\.NET_SessionId=[^;\s,]+/);
  return m ? m[0] : "";
}

function extractInputValue(html, nameOrId) {
  const re = new RegExp(
    `<input[^>]+(?:name|id)=["']${nameOrId}["'][^>]*value=["']([^"']*)["']`,
    "i"
  );
  const m = html.match(re);
  if (m) return m[1];
  const rev = new RegExp(
    `<input[^>]+value=["']([^"']*)["'][^>]+(?:name|id)=["']${nameOrId}["']`,
    "i"
  );
  const m2 = html.match(rev);
  return m2 ? m2[1] : "";
}

function extractCaptchaSrc(html) {
  const m = html.match(/<img[^>]+src=["']([^"']*(?:captcha|Captcha)[^"']*)["']/i);
  return m ? m[1].replace(/&amp;/g, "&") : "";
}

module.exports = async (req, res) => {
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  if (req.method !== "GET") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  try {
    const r = await fetch(`${BASE}/SearchCNIC.aspx`, {
      headers: {
        "User-Agent": UA,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9"
      },
      signal: AbortSignal.timeout(12000)
    });

    const html = await r.text();
    const cookie = extractSessionCookie(r);

    if (!r.ok) {
      return res.status(502).json({
        ok: false,
        error: `Upstream SearchCNIC.aspx returned HTTP ${r.status}`
      });
    }

    if (!cookie) {
      return res.status(502).json({
        ok: false,
        error: "ASP.NET_SessionId nahi mila (upstream ne cookie ya block page bheja)"
      });
    }

    const viewState = extractInputValue(html, "__VIEWSTATE");
    const viewStateGenerator = extractInputValue(html, "__VIEWSTATEGENERATOR");
    const eventValidation = extractInputValue(html, "__EVENTVALIDATION");
    const imgSrc = extractCaptchaSrc(html);

    let captchaDataUrl = "";
    if (imgSrc) {
      const captchaUrl = new URL(imgSrc, BASE).toString();
      const cr = await fetch(captchaUrl, {
        headers: {
          "User-Agent": UA,
          Cookie: cookie,
          Referer: `${BASE}/SearchCNIC.aspx`
        },
        signal: AbortSignal.timeout(12000)
      });
      if (cr.ok) {
        const buf = Buffer.from(await cr.arrayBuffer());
        const mime = (cr.headers.get("content-type") || "image/png").split(";")[0];
        captchaDataUrl = `data:${mime};base64,${buf.toString("base64")}`;
      }
    }

    return res.status(200).json({
      ok: true,
      sessionState: {
        cookie,
        viewState,
        viewStateGenerator,
        eventValidation
      },
      captchaDataUrl,
      hasCaptcha: Boolean(captchaDataUrl)
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err?.name === "TimeoutError" ? "Upstream timeout (12s)" : (err?.message || "Init failed")
    });
  }
};
