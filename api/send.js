// Vercel serverless function: the website's backend for the brief form.
// For every brief it can (each part switches on when its settings exist):
//   1. save the lead in a Supabase table (your lead list, with a status column)
//   2. email the team  (Resend if RESEND_API_KEY is set, otherwise Gmail)
//   3. email the client a short "we received your brief" note (AUTO_REPLY=1)
//   4. ping a Telegram group
// All secrets live in Vercel environment variables, never in the web page.
const nodemailer = require("nodemailer");

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const hits = new Map(); // small per-IP limit (resets when the function restarts)
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clean = (v, max) => String(v == null ? "" : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max);
const list = (v) => String(v || "").split(",").map((x) => x.trim()).filter(Boolean);

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", process.env.ALLOWED_ORIGIN || "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ ok: false, message: "Use POST." });

  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "unknown";
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  if (recent.length >= 5) return res.status(429).json({ ok: false, message: "Too many briefs from this connection. Please try again in a few minutes." });
  recent.push(now); hits.set(ip, recent);

  let b = req.body;
  if (typeof b === "string") { try { b = JSON.parse(b); } catch (e) { b = {}; } }
  b = b || {};
  if (b.website) return res.status(200).json({ ok: true }); // hidden trap field filled: a bot, pretend success

  const name = clean(b.name, 100), phone = clean(b.phone, 20), email = clean(b.email, 120),
        based = clean(b.based, 120), budget = clean(b.budget, 40), message = clean(b.message, 3000);
  if (!name) return res.status(400).json({ ok: false, message: "Please add your name." });
  if (!email && !phone) return res.status(400).json({ ok: false, message: "Please add an email or a phone number." });
  if (phone && !/^\d{10,15}$/.test(phone)) return res.status(400).json({ ok: false, message: "Phone must be 10 to 15 digits." });
  if (email && !EMAIL_RE.test(email)) return res.status(400).json({ ok: false, message: "That email does not look right." });

  const env = process.env;
  const hasDb = !!(env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY);
  const hasResend = !!env.RESEND_API_KEY;
  const hasGmail = !!(env.GMAIL_USER && env.GMAIL_APP_PASSWORD);
  const canMail = !!env.MAIL_TEST || hasResend || hasGmail;
  const hasTg = !!(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID);
  if (!hasDb && !canMail && !hasTg) return res.status(500).json({ ok: false, message: "The backend settings are not set up yet." });

  const rows = [["Name", name], ["Phone", phone || "-"], ["Email", email || "-"], ["Based in", based || "-"], ["Budget", budget || "-"], ["Message", message || "-"]];
  const teamTo = list(env.TO_EMAIL || env.GMAIL_USER || "test@example.com");
  const fromName = env.FROM_NAME || "Altitude 05";

  // one email function, two possible senders
  const sendMail = async ({ to, subject, text, html, replyTo }) => {
    if (hasResend && !env.MAIL_TEST) {
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ from: fromName + " <" + (env.FROM_EMAIL || "onboarding@resend.dev") + ">", to, subject, text, html, reply_to: replyTo }),
      });
      if (!r.ok) throw new Error("resend " + r.status);
      return;
    }
    const transport = env.MAIL_TEST
      ? nodemailer.createTransport({ jsonTransport: true })
      : nodemailer.createTransport({ service: "gmail", auth: { user: env.GMAIL_USER, pass: env.GMAIL_APP_PASSWORD } });
    await transport.sendMail({ from: '"' + fromName + '" <' + (env.GMAIL_USER || "no-reply@example.com") + ">", to, subject, text, html, replyTo });
  };

  const saveLead = async () => {
    const r = await fetch(env.SUPABASE_URL.replace(/\/$/, "") + "/rest/v1/leads", {
      method: "POST",
      headers: { apikey: env.SUPABASE_SERVICE_KEY, Authorization: "Bearer " + env.SUPABASE_SERVICE_KEY, "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ name, phone: phone || null, email: email || null, based: based || null, budget: budget || null, message: message || null, status: "new", source: "website" }),
    });
    if (!r.ok) throw new Error("supabase " + r.status);
  };

  const notifyTeam = () => sendMail({
    to: teamTo, replyTo: email || undefined, subject: "New brief from " + name,
    text: rows.map((r) => r[0] + ": " + r[1]).join("\n"),
    html: '<table cellpadding="8" style="border-collapse:collapse;font-family:Arial,sans-serif">' +
          rows.map((r) => '<tr><td style="border:1px solid #ddd"><b>' + r[0] + '</b></td><td style="border:1px solid #ddd">' + esc(r[1]).replace(/\n/g, "<br>") + "</td></tr>").join("") + "</table>",
  });

  const autoReply = () => sendMail({
    to: [email], subject: "We received your brief | " + fromName, replyTo: teamTo[0],
    text: "Hi " + name + ",\n\nThank you for sending your brief to " + fromName + ". We have received it and will get back to you by email or phone.\n\n" + fromName,
    html: '<div style="font-family:Arial,sans-serif;line-height:1.5"><p>Hi ' + esc(name) + ',</p><p>Thank you for sending your brief to <b>' + esc(fromName) +
          '</b>. We have received it and will get back to you by email or phone.</p><p>' + esc(fromName) + "</p></div>",
  });

  const sendTelegram = async () => {
    const r = await fetch("https://api.telegram.org/bot" + env.TELEGRAM_BOT_TOKEN + "/sendMessage", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text: "New brief on the " + fromName + " website\n\n" + rows.map((x) => x[0] + ": " + x[1]).join("\n") }),
    });
    if (!r.ok) throw new Error("telegram " + r.status);
  };

  const main = [];   // these decide whether the visitor sees "sent"
  if (hasDb) main.push(["lead saved", saveLead()]);
  if (canMail) main.push(["team email", notifyTeam()]);
  if (hasTg) main.push(["telegram", sendTelegram()]);
  const extra = (canMail && email && env.AUTO_REPLY === "1") ? [["auto-reply", autoReply()]] : [];

  const all = main.concat(extra);
  const results = await Promise.allSettled(all.map((x) => x[1]));
  results.forEach((r, i) => { if (r.status === "rejected") console.error(all[i][0] + " failed:", r.reason && r.reason.message); });
  const ok = main.some((x, i) => results[i].status === "fulfilled");
  return ok ? res.status(200).json({ ok: true })
            : res.status(502).json({ ok: false, message: "We could not send the message just now." });
};
