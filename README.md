# Altitude 05 website + backend

**Live site:** [https://altitude05.vercel.app/](https://altitude05.vercel.app/)

The page (index.html) sends every brief to /api/send (api/send.js). That backend, for each brief:
1. saves it as a row in your Supabase table "leads" (name, phone, email, location, budget, message, status)
2. emails the team
3. sends the client a short "we received your brief" email (if AUTO_REPLY=1)
4. optionally pings a Telegram group

Each part switches on only when its settings exist, so you can start small and add the rest later.
The visitor sees "Brief received" as soon as the lead is saved or the team has been notified.

## Set up (once)

### A. Lead database: Supabase (free)
1. Go to https://supabase.com, create a project.
2. Open SQL Editor > New query, paste everything from leads.sql, press Run.
3. Project Settings > API: copy the Project URL and the "service_role" key. Keep the key secret.

### B. Team email
- Now: a Gmail App Password for fearlessaltitude.05@gmail.com
  (Google Account > Security > 2-Step Verification on, then https://myaccount.google.com/apppasswords).
- Later, once you own a domain: make a free Resend account, verify your domain, set RESEND_API_KEY and
  FROM_EMAIL (for example hello@yourdomain.in). Resend is used automatically when RESEND_API_KEY exists.
- TO_EMAIL can list several addresses separated by commas so the whole team is notified.

### C. Deploy on Vercel
1. Upload this folder to a GitHub repo, then import it at https://vercel.com/new (or run: npx vercel).
2. Project > Settings > Environment Variables: add everything you need from .env.example.
3. Redeploy.

### D. Test
Open your live site, send a brief. You should get: a row in Supabase (Table Editor > leads), an email to the team,
and (if AUTO_REPLY=1) an email to the person who sent it. Check Spam the first time.

## Working with your leads
Open Supabase > Table Editor > leads. Change the status column as you go: new, contacted, won, lost.
Use the notes column for call notes. Nothing is lost if an email is missed.

## Telegram group alert (optional)
- In Telegram, message @BotFather, send /newbot, copy the token.
- Make a group with the team and add the bot. Send a message in the group, then open
  https://api.telegram.org/bot<YOUR_TOKEN>/getUpdates and copy the number after "chat":{"id": (it starts with a minus).
- Add TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in Vercel and redeploy.

## Good to know
- Works only on the live Vercel site, not by opening index.html from your computer and not in a preview link.
- Spam protection built in: a hidden trap field and a limit of 5 briefs per connection per 10 minutes.
- Never put the service_role key, the Gmail app password or any token in index.html. If one leaks, delete it and make a new one.
- Set ALLOWED_ORIGIN to your site address so only your site can use the function.
